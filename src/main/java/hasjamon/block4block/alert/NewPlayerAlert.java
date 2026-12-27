package hasjamon.block4block.alert;

import hasjamon.block4block.Block4Block;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

/**
 * SQ132: one line to the owner's own Discord channel when somebody joins for the first time, so they can be there.
 * The channel's webhook address is a secret in new-player-alert.webhook-file, never in the config or the log; without
 * that file nothing is sent. Players see nothing.
 */
public class NewPlayerAlert implements Listener {
    private final Block4Block plugin;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    public NewPlayerAlert(Block4Block plugin) {
        this.plugin = plugin;
        plugin.getLogger().info("New player alert: " + (webhook() == null ? "off, no webhook file" : "on"));
    }

    private URI webhook() {
        String file = plugin.getConfig().getString("new-player-alert.webhook-file");
        try {
            String s = Files.readString(Path.of(file)).trim();
            return s.startsWith("http") ? URI.create(s) : null;
        } catch (IOException | RuntimeException e) {
            return null;   // not set up; the reason is never logged, it could hold the address
        }
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent e) {
        Player p = e.getPlayer();
        if (p.hasPlayedBefore()) return;
        String name = p.getName().replace("_", "\\\\_");   // Discord reads _ as italics; the backslash is escaped for JSON
        int others = plugin.getServer().getOnlinePlayers().size() - 1;
        String text = name + " joined for the first time. " + (others == 0 ? "Nobody else is on." : others == 1 ? "1 other player is on." : others + " other players are on.");
        plugin.getServer().getScheduler().runTaskAsynchronously(plugin, () -> send(text));
    }

    private void send(String text) {
        URI to = webhook();
        if (to == null) return;
        try {
            HttpResponse<Void> r = http.send(HttpRequest.newBuilder(to).timeout(Duration.ofSeconds(15)).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"content\":\"" + text + "\",\"allowed_mentions\":{\"parse\":[]}}")).build(), HttpResponse.BodyHandlers.discarding());
            if (r.statusCode() >= 300) plugin.getLogger().warning("New player alert: Discord answered " + r.statusCode());
        } catch (IOException | RuntimeException ex) {
            plugin.getLogger().warning("New player alert could not be sent (" + ex.getClass().getSimpleName() + ")");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
    }
}
