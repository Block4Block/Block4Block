package hasjamon.block4block.listener;

import hasjamon.block4block.Block4Block;
import hasjamon.block4block.utils.utils;
import org.bukkit.ChatColor;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerQuitEvent;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** SQ134: after a death without a bed set, one grey line says where the dropped things are, for the 5 minutes they last. */
public class DeathPlace implements Listener {
    private static final Map<UUID, Location> dropped = new HashMap<>();

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onDeath(PlayerDeathEvent e) {
        if (e.getKeepInventory() || e.getDrops().isEmpty()) dropped.remove(e.getEntity().getUniqueId());
        else dropped.put(e.getEntity().getUniqueId(), e.getEntity().getLocation());
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent e) {
        dropped.remove(e.getPlayer().getUniqueId());
    }

    /** Tells the player, once per death. Returns false when nothing was dropped. */
    static boolean tell(Block4Block plugin, Player p) {
        Location at = dropped.remove(p.getUniqueId());
        if (at == null) return false;
        boolean coords = !plugin.getConfig().getBoolean("hide-coords-globally") && utils.showCoordsInMsgs(p);
        String world = at.getWorld().equals(p.getWorld()) ? "" : " in " + utils.getWorldName(at.getWorld().getEnvironment());
        p.sendMessage(ChatColor.GRAY + (coords
                ? "Your things are at " + at.getBlockX() + " " + at.getBlockY() + " " + at.getBlockZ() + world + ", for 5 minutes."
                : "Your things stay where you died for 5 minutes."));
        return true;
    }
}
