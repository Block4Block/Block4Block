package hasjamon.block4block.quest;

import hasjamon.block4block.Block4Block;
import hasjamon.block4block.utils.utils;
import org.bukkit.Bukkit;
import org.bukkit.ChunkSnapshot;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.entity.Player;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Points a player at the nearest natural source of one material: an arrow that turns with them, and a distance.
 * It reads chunks that already exist, ring by ring outwards, and never makes new ones. A plant on claimed land is
 * never pointed at: it's somebody's farm.
 */
class BlockPointer {
    private static final int CHUNKS_PER_TICK = 6;
    private static final long CHUNK_TTL_MS = 10 * 60_000;
    private static final double SEARCH_AGAIN_AFTER = 32;   // blocks walked since the last search
    private static final String ARROWS = "\u2191\u2197\u2192\u2198\u2193\u2199\u2190\u2196";   // ahead, then clockwise

    private record Spot(int x, int y, int z) {}
    private record Scan(long at, List<Spot> spots) {}

    private static final class Search {
        Location from;
        long startedAt;
        boolean running;
    }

    private final Block4Block plugin;
    private final Material material;
    private final int radius;      // chunks
    private final Map<UUID, Map<Long, Scan>> chunks = new HashMap<>();   // world -> chunk key -> what's in it
    private final Map<UUID, Search> searches = new HashMap<>();
    private final List<int[]> offsets = new ArrayList<>();               // nearest first

    BlockPointer(Block4Block plugin, Material material, int radiusBlocks) {
        this.plugin = plugin;
        this.material = material;
        this.radius = Math.max(1, radiusBlocks / 16);
        for (int x = -radius; x <= radius; x++) for (int z = -radius; z <= radius; z++)
            if (x * x + z * z <= radius * radius) offsets.add(new int[]{x, z});
        offsets.sort(Comparator.comparingInt(o -> o[0] * o[0] + o[1] * o[1]));
    }

    void forget(Player p) { searches.remove(p.getUniqueId()); }

    /** " ↗ 43 blocks", or "" while nothing is known. Starts a search when one is due. */
    String text(Player p) {
        Location at = p.getLocation();
        World w = at.getWorld();
        if (w == null || w.getEnvironment() != World.Environment.NORMAL) return "";
        searchIfDue(p, at);
        Spot s = nearest(w, at);
        if (s == null) return "";
        double dx = s.x + 0.5 - at.getX(), dz = s.z + 0.5 - at.getZ();
        long d = Math.round(Math.hypot(dx, dz));
        if (d > radius * 16L) return "";
        if (d <= 2) return " &7- right here";
        double turn = Math.toDegrees(Math.atan2(-dx, dz)) - at.getYaw();
        int i = Math.floorMod((int) Math.round(turn / 45), 8);
        return " &b" + ARROWS.charAt(i) + " " + d + " blocks";
    }

    private Spot nearest(World w, Location at) {
        Map<Long, Scan> known = chunks.get(w.getUID());
        if (known == null) return null;
        List<Spot> all = new ArrayList<>();
        for (Scan c : known.values()) all.addAll(c.spots);
        all.sort(Comparator.comparingDouble(s -> dist2(s, at)));
        for (Spot s : all) {
            if (plugin.cfg.getClaimData().contains(utils.getClaimID(new Location(w, s.x, s.y, s.z)))) continue;
            if (w.isChunkLoaded(s.x >> 4, s.z >> 4) && w.getBlockAt(s.x, s.y, s.z).getType() != material) {
                known.get(key(s.x >> 4, s.z >> 4)).spots.remove(s);   // harvested since
                continue;
            }
            return s;
        }
        return null;
    }

    private void searchIfDue(Player p, Location at) {
        Search s = searches.computeIfAbsent(p.getUniqueId(), k -> new Search());
        if (s.running) return;
        boolean moved = s.from == null || s.from.getWorld() != at.getWorld()
                || Math.hypot(s.from.getX() - at.getX(), s.from.getZ() - at.getZ()) > SEARCH_AGAIN_AFTER;
        if (!moved && System.currentTimeMillis() - s.startedAt < CHUNK_TTL_MS) return;
        s.from = at.clone();
        s.startedAt = System.currentTimeMillis();
        s.running = true;
        step(p, s, at.getWorld(), at.getBlockX() >> 4, at.getBlockZ() >> 4, 0);
    }

    /** Reads the next few chunks; goes on until the nearest spot is nearer than the chunks still to read. */
    private void step(Player p, Search s, World w, int cx, int cz, int next) {
        if (!p.isOnline() || searches.get(p.getUniqueId()) != s) { s.running = false; return; }
        Map<Long, Scan> known = chunks.computeIfAbsent(w.getUID(), k -> new HashMap<>());
        long now = System.currentTimeMillis();
        List<int[]> batch = new ArrayList<>();
        int i = next;
        for (; i < offsets.size() && batch.size() < CHUNKS_PER_TICK; i++) {
            int[] o = offsets.get(i);
            Scan c = known.get(key(cx + o[0], cz + o[1]));
            if (c == null || now - c.at > CHUNK_TTL_MS) batch.add(o);
        }
        int after = i;
        Runnable then = () -> {
            Spot best = nearest(w, s.from);
            double reached = after >= offsets.size() ? Double.MAX_VALUE
                    : Math.max(0, Math.hypot(offsets.get(after)[0], offsets.get(after)[1]) - 1.5) * 16;
            if (after >= offsets.size() || (best != null && Math.sqrt(dist2(best, s.from)) <= reached)) s.running = false;
            else step(p, s, w, cx, cz, after);
        };
        if (batch.isEmpty()) { Bukkit.getScheduler().runTask(plugin, then); return; }
        AtomicInteger left = new AtomicInteger(batch.size());
        for (int[] o : batch) {
            int x = cx + o[0], z = cz + o[1];
            w.getChunkAtAsync(x, z, false).whenComplete((chunk, err) -> {
                ChunkSnapshot snap = chunk == null ? null : chunk.getChunkSnapshot(false, false, false);
                Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
                    List<Spot> found = snap == null ? new ArrayList<>() : scan(snap, w.getMinHeight(), w.getMaxHeight());
                    Bukkit.getScheduler().runTask(plugin, () -> {
                        known.put(key(x, z), new Scan(System.currentTimeMillis(), found));
                        if (left.decrementAndGet() == 0) then.run();
                    });
                });
            });
        }
    }

    /** The lowest block of each plant: cutting the ones above it leaves the plant to grow again. */
    private List<Spot> scan(ChunkSnapshot c, int minY, int maxY) {
        List<Spot> out = new ArrayList<>();
        for (int section = 0; section < (maxY - minY) >> 4; section++) {
            if (c.isSectionEmpty(section)) continue;
            int y0 = minY + section * 16;
            if (y0 < 48) continue;   // plants on the surface only
            for (int x = 0; x < 16; x++) for (int z = 0; z < 16; z++) for (int y = y0; y < y0 + 16; y++)
                if (c.getBlockType(x, y, z) == material && c.getBlockType(x, y - 1, z) != material)
                    out.add(new Spot((c.getX() << 4) + x, y, (c.getZ() << 4) + z));
        }
        return out;
    }

    private static double dist2(Spot s, Location at) {
        double dx = s.x + 0.5 - at.getX(), dz = s.z + 0.5 - at.getZ();
        return dx * dx + dz * dz;
    }

    private static long key(int x, int z) { return ((long) x << 32) ^ (z & 0xffffffffL); }
}
