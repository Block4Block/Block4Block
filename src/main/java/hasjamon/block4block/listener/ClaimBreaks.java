package hasjamon.block4block.listener;

import hasjamon.block4block.Block4Block;
import hasjamon.block4block.utils.utils;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.World;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.player.PlayerJoinEvent;

import java.io.File;
import java.io.IOException;

/**
 * SQ136: a claim's members read at login how many blocks others broke in it while they were away. Not who did it: that
 * stays part of the game. A lost claim has its own message, so it gets no line here. Counts blocks broken by hand, not
 * by explosions. claim-breaks.yml holds member (lower case) -> claim ID -> count.
 */
public class ClaimBreaks implements Listener {
    private static final int MAX_LINES = 5;
    private final Block4Block plugin;
    private final File file;
    private final YamlConfiguration data;
    private boolean dirty;

    public ClaimBreaks(Block4Block plugin) {
        this.plugin = plugin;
        this.file = new File(plugin.getDataFolder(), "claim-breaks.yml");
        this.data = YamlConfiguration.loadConfiguration(file);
        Bukkit.getScheduler().runTaskTimer(plugin, this::save, 20L * 60, 20L * 60);
    }

    // Blocks that drop nothing are set to air and their event cancelled (utils.b4bCheck), so a cancelled event whose
    // block is gone counts as broken too.
    @EventHandler(priority = EventPriority.MONITOR)
    public void onBreak(BlockBreakEvent e) {
        if (e.isCancelled() && !e.getBlock().getType().isAir()) return;
        String claim = utils.getClaimID(e.getBlock().getLocation());
        String[] members = utils.getMembers(claim);
        if (members == null || utils.isMemberOfClaim(members, e.getPlayer())) return;
        for (String m : members) {
            if (!m.matches("\\w{1,16}") || Bukkit.getPlayerExact(m) != null) continue;
            String path = m.toLowerCase() + "." + claim;
            data.set(path, data.getInt(path) + 1);
            dirty = true;
        }
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent e) {
        Player p = e.getPlayer();
        ConfigurationSection mine = data.getConfigurationSection(p.getName().toLowerCase());
        if (mine == null) return;
        boolean coords = !plugin.getConfig().getBoolean("hide-coords-globally") && utils.showCoordsInMsgs(p);
        int lines = 0, more = 0;
        for (String claim : mine.getKeys(false)) {
            String[] members = utils.getMembers(claim);
            if (members == null || !utils.isMemberOfClaim(members, p)) continue;
            if (++lines > MAX_LINES) { more++; continue; }
            int n = mine.getInt(claim);
            var data = plugin.cfg.getClaimData();
            World.Environment env = World.Environment.valueOf(claim.split("\\|")[0]);
            p.sendMessage(ChatColor.GRAY + "While you were away, " + n + (n == 1 ? " block was" : " blocks were") + " broken in your claim at "
                    + (coords ? (int) data.getDouble(claim + ".location.X") + ", " + (int) data.getDouble(claim + ".location.Z") : "[hidden]")
                    + (env == World.Environment.NORMAL ? "" : " in " + utils.getWorldName(env)) + ".");
        }
        if (more > 0) p.sendMessage(ChatColor.GRAY + "... and in " + more + " more of your claims.");
        data.set(p.getName().toLowerCase(), null);
        dirty = true;
    }

    public void save() {
        if (!dirty) return;
        try { data.save(file); dirty = false; } catch (IOException ex) { plugin.getLogger().warning("Could not save claim-breaks.yml: " + ex.getMessage()); }
    }
}
