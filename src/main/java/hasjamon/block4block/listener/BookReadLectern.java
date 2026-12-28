package hasjamon.block4block.listener;


import hasjamon.block4block.Block4Block;
import hasjamon.block4block.utils.utils;

import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.block.Block;
import org.bukkit.block.BlockState;
import org.bukkit.block.Lectern;
import org.bukkit.configuration.file.FileConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.block.Action;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.BookMeta;

import java.util.*;


/*
 * Master Book copies on lecterns: an out-of-date copy is rewritten from its Master Book when read.
 * Uses only Paper's API (no ProtocolLib since 4.11).
 */
public class BookReadLectern implements Listener {
    private final Block4Block plugin;
    private final Map<String, Boolean> processingLecterns = new HashMap<>();

    public BookReadLectern(Block4Block plugin) {
        this.plugin = plugin;
    }

    @EventHandler
    public void onLecternRead(PlayerInteractEvent e) {
        if (e.getAction() != Action.RIGHT_CLICK_BLOCK || e.getClickedBlock() == null
                || e.getClickedBlock().getType() != Material.LECTERN) return;

        Player player = e.getPlayer();
        Block lecternBlock = e.getClickedBlock();
        String lecternKey = lecternBlock.getWorld().getName() + "," +
                lecternBlock.getX() + "," +
                lecternBlock.getY() + "," +
                lecternBlock.getZ();

        if (processingLecterns.getOrDefault(lecternKey, false)) return;

        BlockState state = lecternBlock.getState();
        if (!(state instanceof Lectern)) return;

        Lectern lectern = (Lectern) state;
        ItemStack book = lectern.getInventory().getItem(0);
        if (book == null || book.getType() != Material.WRITTEN_BOOK) return;

        BookMeta meta = (BookMeta) book.getItemMeta();
        if (meta == null) return;
        meta = plugin.history.strip(meta);   // compare without the history page

        boolean bookNeedsUpdate = false;

        if (meta.getLore() != null) {
            try {
                FileConfiguration masterBooks = plugin.cfg.getMasterBooks();
                String bookID = String.join("", meta.getLore()).substring(17);

                if (plugin.getConfig().getBoolean("enable-master-books")
                        && masterBooks.contains(bookID + ".pages")) {
                    List<String> masterBookPages = masterBooks.getStringList(bookID + ".pages");

                    if (!meta.getPages().equals(masterBookPages)) {
                        meta.setPages(masterBookPages);
                        bookNeedsUpdate = true;
                    }
                }
            } catch (Exception ex) {
                plugin.getLogger().warning("Error processing book lore: " + ex.getMessage());
            }
        }

        String claimID = utils.getClaimID(lectern.getLocation());
        if (plugin.getConfig().getBoolean("enable-claim-takeovers")) {
            FileConfiguration claimTakeovers = plugin.cfg.getClaimTakeovers();

            if (claimTakeovers.contains(claimID)) {
                List<String> replacements = claimTakeovers.getStringList(claimID);
                if (!replacements.isEmpty()) {
                    List<String> pages = meta.getPages();
                    boolean contentChanged = false;

                    for (String replacement : replacements) {
                        String[] parts = replacement.split("\\|");
                        if (parts.length == 2 && utils.replaceInClaimPages(pages, parts[0], parts[1])) {
                            contentChanged = true;
                        }
                    }

                    if (contentChanged) {
                        meta.setPages(pages);
                        bookNeedsUpdate = true;
                        claimTakeovers.set(claimID, null);
                        plugin.cfg.saveClaimTakeovers();
                    }
                }
            }
        }

        if (bookNeedsUpdate) {
            e.setCancelled(true);
            processingLecterns.put(lecternKey, true);

            FileConfiguration claimData = plugin.cfg.getClaimData();
            boolean isClaimed = claimData.contains(claimID);
            boolean isClaimBlock = utils.isClaimBlock(lecternBlock);

            List<String> members = null;
            if (isClaimed && isClaimBlock) {
                members = Arrays.asList(utils.getMembers(claimID));
            }

            book.setItemMeta(isClaimBlock ? plugin.history.apply(claimID, meta) : meta);

            if (isClaimed && isClaimBlock && members != null) {
                String membersString = String.join("\n", members); // Convert to String
                claimData.set(claimID + ".members", membersString);
                plugin.cfg.saveClaimData();
            }

            // Write the updated book into the lectern through its snapshot. The old code cleared and refilled the live
            // inventory, then called update(), which wrote this snapshot's old book back over it. It also sent the
            // player a block entity packet through ProtocolLib, which has thrown since 1.18 changed that packet;
            // opening the lectern below shows the player the updated book without it.
            lectern.getSnapshotInventory().setItem(0, book);
            lectern.update(true);

            Bukkit.getScheduler().runTaskLater(plugin, () -> {
                if (lecternBlock.getState() instanceof Lectern current)
                    player.openInventory(current.getInventory());
                processingLecterns.remove(lecternKey);
            }, 1L);
        }
    }
}
