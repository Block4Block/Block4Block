package hasjamon.block4block.versions;

import com.github.retrooper.packetevents.PacketEvents;
import com.github.retrooper.packetevents.event.PacketListener;
import com.github.retrooper.packetevents.event.PacketListenerCommon;
import com.github.retrooper.packetevents.event.PacketListenerPriority;
import com.github.retrooper.packetevents.event.PacketReceiveEvent;
import com.github.retrooper.packetevents.protocol.ConnectionState;
import com.github.retrooper.packetevents.protocol.packettype.PacketType;
import com.github.retrooper.packetevents.wrapper.handshaking.client.WrapperHandshakingClientHandshake;
import hasjamon.block4block.Block4Block;
import org.bukkit.Bukkit;
import org.bukkit.configuration.file.YamlConfiguration;

import java.io.File;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;

/**
 * Counts the players turned away because their Minecraft is another version than the server's; the server itself logs
 * nothing about them. refused-versions.yml gets, per day and per version number (Minecraft's protocol number), the
 * tries and how many different players they came from, and nothing else: addresses are only kept in memory, for that
 * day, to tell one player trying five times from five players. Needs PacketEvents.
 */
public final class RefusedVersions implements PacketListener {
    private static final int MAX_SEEN = 10_000, MAX_VERSIONS = 50;   // a flood of bots can't fill the memory or the file
    private static RefusedVersions instance;
    private static PacketListenerCommon registered;
    private final Block4Block plugin;
    private final File file;
    private final YamlConfiguration data;
    private final Set<String> seen = new HashSet<>();
    private String day = "";
    private boolean dirty;

    private RefusedVersions(Block4Block plugin) {
        this.plugin = plugin;
        this.file = new File(plugin.getDataFolder(), "refused-versions.yml");
        this.data = YamlConfiguration.loadConfiguration(file);
    }

    public static void enable(Block4Block plugin) {
        instance = new RefusedVersions(plugin);
        registered = PacketEvents.getAPI().getEventManager().registerListener(instance, PacketListenerPriority.MONITOR);
        Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, instance::save, 20L * 60, 20L * 60);
    }

    public static void disable() {
        if (registered != null) PacketEvents.getAPI().getEventManager().unregisterListener(registered);
        if (instance != null) instance.save();
        registered = null;
        instance = null;
    }

    @Override
    public void onPacketReceive(PacketReceiveEvent e) {
        if (e.getPacketType() != PacketType.Handshaking.Client.HANDSHAKE) return;
        WrapperHandshakingClientHandshake h = new WrapperHandshakingClientHandshake(e);
        if (h.getNextConnectionState() != ConnectionState.LOGIN) return;   // the server list asking, not a player joining
        int theirs = h.getProtocolVersion(), ours = PacketEvents.getAPI().getServerManager().getVersion().getProtocolVersion();
        if (theirs == ours) return;
        InetSocketAddress a = e.getUser().getAddress();
        count(theirs, theirs > ours, a == null || a.getAddress() == null ? "?" : a.getAddress().getHostAddress());
    }

    private synchronized void count(int version, boolean newer, String from) {
        String today = LocalDate.now().toString();
        if (!today.equals(day)) { day = today; seen.clear(); }
        String base = today + "." + (newer ? "newer" : "older") + "." + version;
        var list = data.getConfigurationSection(today + "." + (newer ? "newer" : "older"));
        if (!data.contains(base) && list != null && list.getKeys(false).size() >= MAX_VERSIONS) return;
        data.set(base + ".tries", data.getInt(base + ".tries") + 1);
        if (seen.size() < MAX_SEEN && seen.add(version + "|" + from)) data.set(base + ".players", data.getInt(base + ".players") + 1);
        dirty = true;
    }

    private synchronized void save() {
        if (!dirty) return;
        try { data.save(file); dirty = false; } catch (IOException e) { plugin.getLogger().warning("Could not save refused-versions.yml: " + e.getMessage()); }
    }
}
