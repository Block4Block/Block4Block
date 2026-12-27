package hasjamon.block4block.history;

import hasjamon.block4block.Block4Block;
import hasjamon.block4block.utils.utils;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.block.Block;
import org.bukkit.block.Lectern;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.Event;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.entity.ItemSpawnEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerTakeLecternBookEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.BookMeta;
import org.bukkit.map.MinecraftFont;
import org.bukkit.persistence.PersistentDataType;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * The last page of a claim book on its lectern: per day, which blocks were broken by hand by players who aren't members,
 * never by whom (SQ136, SQ141). One line a day; a day whose blocks don't fit on one line says only how many.
 * The page is written when the book is opened and removed when the book leaves the lectern. The history belongs to the
 * claim: a new claim starts empty. claimhistory.yml holds, per claim and day, the number of each block.
 */
public final class ClaimHistory implements Listener {
    static final String HEADER = "Broken by others";
    private static final int DAYS = 13;           // a book page has 14 lines, one is the header
    private static final int LINE_WIDTH = 114;    // pixels in a line of a book page
    private static final int MAX_PAGES = 100;     // a book and quill can't hold more
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH);
    private final Block4Block plugin;
    private final NamespacedKey pageKey;
    private final File file;
    private final YamlConfiguration data;
    private boolean dirty;

    public ClaimHistory(Block4Block plugin) {
        this.plugin = plugin;
        this.pageKey = new NamespacedKey(plugin, "history_page");
        this.file = new File(plugin.getDataFolder(), "claimhistory.yml");
        this.data = YamlConfiguration.loadConfiguration(file);
        Bukkit.getScheduler().runTaskTimer(plugin, this::save, 20L * 60, 20L * 60);
    }

    /** Counts a block that a player breaks, if it's in a claim they aren't a member of. A disguise doesn't hide it. */
    public void record(Player p, Block b) {
        String claimID = utils.getClaimID(b.getLocation());
        String[] members = utils.getMembers(claimID);
        if (members == null || utils.isMemberOfClaim(members, p, false)) return;

        String path = claimID + "." + LocalDate.now() + "." + b.getType().name();
        data.set(path, data.getInt(path) + 1);
        dirty = true;

        ConfigurationSection days = data.getConfigurationSection(claimID);
        if (days != null && days.getKeys(false).size() > DAYS)
            days.getKeys(false).stream().min(String::compareTo).ifPresent(oldest -> days.set(oldest, null));
    }

    /** A newly placed claim starts without a history. */
    public void clear(String claimID) {
        if (!data.contains(claimID)) return;
        data.set(claimID, null);
        dirty = true;
    }

    public void save() {
        // Claims that are gone take their history with them
        for (String claimID : data.getKeys(false))
            if (!plugin.cfg.getClaimData().contains(claimID)) clear(claimID);
        if (!dirty) return;
        try {
            // Written beside the old file first, so a crash halfway can't leave half a history
            File next = new File(file.getPath() + ".new");
            data.save(next);
            Files.move(next.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            dirty = false;
        } catch (IOException e) {
            plugin.getLogger().warning("Couldn't save claimhistory.yml: " + e.getMessage());
        }
    }

    /** The page's text, or null if nobody else has broken anything here. */
    String page(String claimID) {
        ConfigurationSection days = data.getConfigurationSection(claimID);
        if (days == null) return null;
        List<String> lines = new ArrayList<>();
        for (String day : days.getKeys(false)) {
            ConfigurationSection blocks = days.getConfigurationSection(day);
            if (blocks == null) continue;
            Map<String, Integer> counts = new TreeMap<>();
            for (String type : blocks.getKeys(false)) counts.merge(blockName(type), blocks.getInt(type), Integer::sum);
            if (counts.isEmpty()) continue;
            try {
                lines.add(day + " " + line(LocalDate.parse(day), counts));
            } catch (DateTimeParseException e) {
                // a line somebody edited by hand: leave it out, the rest of the page still shows
            }
        }
        if (lines.isEmpty()) return null;
        lines.sort((a, b) -> b.compareTo(a));   // newest first; each still starts with its date, 2026-12-27
        StringBuilder page = new StringBuilder(HEADER);
        for (String line : lines.subList(0, Math.min(DAYS, lines.size()))) page.append('\n').append(line.substring(11));
        return page.toString();
    }

    static String line(LocalDate day, Map<String, Integer> counts) {
        String start = DAY.format(day) + ": ";
        List<String> parts = new ArrayList<>();
        counts.entrySet().stream().sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
                .forEach(e -> parts.add(e.getValue() + " " + e.getKey()));
        String full = start + String.join(", ", parts);
        if (MinecraftFont.Font.getWidth(full) <= LINE_WIDTH) return full;
        int total = counts.values().stream().mapToInt(Integer::intValue).sum();
        return start + total + (total == 1 ? " block" : " blocks");
    }

    static String blockName(String type) {
        return type.replace("WALL_", "").replace('_', ' ').toLowerCase(Locale.ENGLISH);
    }

    /** Takes the history page out of a book, if it has one. */
    public BookMeta strip(BookMeta meta) {
        if (!meta.getPersistentDataContainer().has(pageKey, PersistentDataType.BYTE)) return meta;
        int last = meta.getPageCount();
        if (last > 0 && meta.getPage(last).startsWith(HEADER)) {
            List<Component> pages = new ArrayList<>(meta.pages());
            pages.removeLast();
            meta = meta.pages(pages);
        }
        meta.getPersistentDataContainer().remove(pageKey);
        return meta;
    }

    /** Gives a claim's book its up-to-date history page. */
    public BookMeta apply(String claimID, BookMeta meta) {
        meta = strip(meta);
        String page = page(claimID);
        if (page != null && meta.getPageCount() < MAX_PAGES) {
            meta.addPages(Component.text(page));
            meta.getPersistentDataContainer().set(pageKey, PersistentDataType.BYTE, (byte) 1);
        }
        return meta;
    }

    private static boolean isBook(ItemStack item) {
        return item != null && (item.getType() == Material.WRITTEN_BOOK || item.getType() == Material.WRITABLE_BOOK);
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBreak(BlockBreakEvent e) {
        record(e.getPlayer(), e.getBlock());
    }

    // After the other listeners, so BookReadLectern has already brought a Master Book copy up to date
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onRead(PlayerInteractEvent e) {
        Block b = e.getClickedBlock();
        if (e.getAction() != Action.RIGHT_CLICK_BLOCK || b == null || b.getType() != Material.LECTERN
                || e.useInteractedBlock() == Event.Result.DENY) return;
        if (!(b.getState() instanceof Lectern lectern)) return;
        ItemStack book = lectern.getInventory().getItem(0);
        if (!isBook(book)) return;

        // A claim can end while its book stays (a Master Book that's no longer a claim book): then the page goes
        ItemStack updated = book.clone();
        BookMeta meta = (BookMeta) updated.getItemMeta();
        updated.setItemMeta(utils.isClaimBlock(b) ? apply(utils.getClaimID(b.getLocation()), meta) : strip(meta));
        if (updated.equals(book)) return;

        // Through the snapshot: putting a book in the live lectern turns it back to the first page
        int open = lectern.getPage();
        lectern.getSnapshotInventory().setItem(0, updated);
        lectern.setPage(Math.min(open, Math.max(0, ((BookMeta) updated.getItemMeta()).getPageCount() - 1)));
        lectern.update(true, false);
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onTake(PlayerTakeLecternBookEvent e) {
        ItemStack book = e.getBook();
        if (isBook(book)) book.setItemMeta(strip((BookMeta) book.getItemMeta()));
    }

    // The lectern was broken, blown up or burnt and drops its book
    @EventHandler(priority = EventPriority.LOWEST, ignoreCancelled = true)
    public void onDrop(ItemSpawnEvent e) {
        ItemStack item = e.getEntity().getItemStack();
        if (!isBook(item) || !item.getItemMeta().getPersistentDataContainer().has(pageKey, PersistentDataType.BYTE)) return;
        item.setItemMeta(strip((BookMeta) item.getItemMeta()));
        e.getEntity().setItemStack(item);
    }
}
