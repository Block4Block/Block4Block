package hasjamon.block4block.found;

import hasjamon.block4block.Block4Block;
import net.md_5.bungee.api.ChatColor;
import net.md_5.bungee.api.chat.BaseComponent;
import net.md_5.bungee.api.chat.ClickEvent;
import net.md_5.bungee.api.chat.HoverEvent;
import net.md_5.bungee.api.chat.TextComponent;
import net.md_5.bungee.api.chat.hover.content.Text;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;

import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * "How did you find Block4Block?" (January target, BIZ33): asked once, a few seconds after a newcomer's first claim,
 * as one line of clickable answers. Nothing to type, nothing required: ignoring it is fine. Each ask and each answer
 * is one line in plugins/Block4Block/found.csv (time, event, answer), with no names, so the Business session can
 * count channels and the answer rate from the daily backups. found.yml keeps who was asked, so nobody is asked twice.
 */
public class FoundQuestion implements CommandExecutor {
    public static FoundQuestion instance;
    private final Block4Block plugin;
    private final File askedFile, csv;
    private final YamlConfiguration asked;

    public FoundQuestion(Block4Block plugin) {
        this.plugin = plugin;
        this.askedFile = new File(plugin.getDataFolder(), "found.yml");
        this.csv = new File(plugin.getDataFolder(), "found.csv");
        this.asked = YamlConfiguration.loadConfiguration(askedFile);
        instance = this;
    }

    private ConfigurationSection cfg() { return plugin.getConfig().getConfigurationSection("found-question"); }

    private Map<String, String> answers() {
        Map<String, String> m = new LinkedHashMap<>();
        ConfigurationSection a = cfg() == null ? null : cfg().getConfigurationSection("answers");
        if (a != null) for (String k : a.getKeys(false)) m.put(k, a.getString(k));
        return m;
    }

    /** Called when the claim questline finishes; asks after the title has faded, once per player. */
    public void askLater(Player p) {
        if (!plugin.getConfig().getBoolean("found-question.enabled")) return;
        if (asked.contains(p.getUniqueId().toString())) return;
        Bukkit.getScheduler().runTaskLater(plugin, () -> ask(p), 20L * plugin.getConfig().getInt("found-question.delay-seconds"));
    }

    private void ask(Player p) {
        if (!p.isOnline() || asked.contains(p.getUniqueId().toString())) return;
        asked.set(p.getUniqueId().toString(), "asked");
        save();
        log("asked", "");
        // One chat message, question and answers together (the owner, SQ115: don't flood the chat)
        List<BaseComponent> line = new ArrayList<>();
        TextComponent q = new TextComponent(plugin.getConfig().getString("found-question.question") + " ");
        q.setColor(ChatColor.GOLD);
        line.add(q);
        for (Map.Entry<String, String> a : answers().entrySet()) {
            TextComponent b = new TextComponent("[" + a.getValue() + "]");
            b.setColor(ChatColor.AQUA);
            b.setClickEvent(new ClickEvent(ClickEvent.Action.RUN_COMMAND, "/b4bfound " + a.getKey()));
            b.setHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT, new Text("Click to answer")));
            line.add(b);
            line.add(new TextComponent(" "));
        }
        p.spigot().sendMessage(line.toArray(new BaseComponent[0]));
    }

    @Override
    public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (!(sender instanceof Player p) || args.length != 1) return true;
        String key = args[0].toLowerCase();
        String id = p.getUniqueId().toString();
        if (!answers().containsKey(key) || !"asked".equals(asked.getString(id))) return true;   // only once, only when asked
        asked.set(id, key);
        save();
        log("answer", key);
        p.sendActionBar(net.kyori.adventure.text.Component.text(plugin.getConfig().getString("found-question.thanks"),
                net.kyori.adventure.text.format.NamedTextColor.GRAY));   // the action bar, so it adds no chat line
        return true;
    }

    private void save() {
        try { asked.save(askedFile); } catch (IOException e) { plugin.getLogger().warning("Could not save found.yml: " + e.getMessage()); }
    }

    private synchronized void log(String event, String answer) {
        boolean head = !csv.exists();
        try (FileWriter w = new FileWriter(csv, true)) {
            if (head) w.write("time,event,answer\n");
            w.write(Instant.now().toString() + "," + event + "," + answer + "\n");
        } catch (IOException e) {
            plugin.getLogger().warning("Could not write found.csv: " + e.getMessage());
        }
    }
}
