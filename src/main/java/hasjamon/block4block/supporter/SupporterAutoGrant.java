package hasjamon.block4block.supporter;

import hasjamon.block4block.Block4Block;
import net.md_5.bungee.api.ChatColor;
import net.md_5.bungee.api.chat.ClickEvent;
import net.md_5.bungee.api.chat.ComponentBuilder;
import net.md_5.bungee.api.chat.HoverEvent;
import net.md_5.bungee.api.chat.TextComponent;
import net.md_5.bungee.api.chat.hover.content.Text;
import org.bukkit.Bukkit;
import org.bukkit.OfflinePlayer;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabExecutor;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Supporter cosmetics without an op (SQ101-SQ103, 17 December). /support shows what a membership buys and the
 * player's own code (one click copies it); a member pastes the code into their Ko-fi message. The request service
 * turns each membership payment into a grant, and this class asks it for new grants once a minute, adds the days
 * and reports back. /supporter color lets a supporter pick their claim colour (SQ102). Cosmetic only (BIZ8).
 */
public class SupporterAutoGrant implements TabExecutor {
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // no 0/O or 1/I to mix up
    private static final Pattern GRANT = Pattern.compile("\\{\"id\":\\s*(\\d+),\\s*\"code\":\\s*\"(B4B-[A-Z0-9]{4})\",\\s*\"days\":\\s*(\\d+)\\}");
    private final Block4Block plugin;
    private final SupporterPerks perks;
    private final File file;
    private final YamlConfiguration codes;
    private final SecureRandom random = new SecureRandom();
    private String base, secret;

    public SupporterAutoGrant(Block4Block plugin, SupporterPerks perks) {
        this.plugin = plugin;
        this.perks = perks;
        this.file = new File(plugin.getDataFolder(), "supportcodes.yml");
        this.codes = YamlConfiguration.loadConfiguration(file);
        startPolling();
    }

    // ---- codes ---------------------------------------------------------------------------------------------

    public synchronized String codeOf(OfflinePlayer p) {
        String key = "players." + p.getUniqueId();
        String code = codes.getString(key);
        if (code != null) return code;
        do {
            StringBuilder b = new StringBuilder("B4B-");
            for (int i = 0; i < 4; i++) b.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
            code = b.toString();
        } while (codes.contains("codes." + code));
        codes.set(key, code);
        codes.set("codes." + code, p.getUniqueId().toString());
        try { codes.save(file); } catch (IOException e) { plugin.getLogger().severe("Could not save supportcodes.yml: " + e.getMessage()); }
        return code;
    }

    private synchronized UUID playerOf(String code) {
        String id = codes.getString("codes." + code);
        return id == null ? null : UUID.fromString(id);
    }

    // ---- commands ------------------------------------------------------------------------------------------

    @Override
    public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (!(sender instanceof Player p)) { sender.sendMessage("Players only."); return true; }
        if (cmd.getName().equalsIgnoreCase("support")) { showSupport(p); return true; }
        // /supporter color [colour]
        if (args.length == 0 || !args[0].equalsIgnoreCase("color")) { p.sendMessage(ChatColor.GRAY + "Use /supporter color <colour>."); return true; }
        long until = perks.until(p.getUniqueId(), SupporterPerks.PREFIX);
        if (until < 0) { p.sendMessage(ChatColor.GRAY + "Choosing a claim colour is part of the Supporter membership: see /support."); return true; }
        if (args.length < 2 || !perks.colorNames().contains(args[1].toLowerCase(Locale.ROOT))) {
            p.sendMessage(ChatColor.GOLD + "Pick a colour: " + ChatColor.RESET + String.join(", ", perks.colorNames()) + ChatColor.GRAY + "  (/supporter color <colour>)");
            return true;
        }
        String color = args[1].toLowerCase(Locale.ROOT);
        // the colour lasts exactly as long as the membership
        if (until == 0) perks.grant(p, SupporterPerks.CLAIM_COLOR, color, 0, "self");
        else setUntil(p, until, color);
        p.sendMessage(ChatColor.GOLD + "Your claims and name are now " + color + ".");
        return true;
    }

    private void setUntil(Player p, long until, String color) {
        long days = Math.max(1, (until - System.currentTimeMillis() + 86_399_999L) / 86_400_000L);
        perks.remove(p.getUniqueId(), SupporterPerks.CLAIM_COLOR);
        perks.grant(p, SupporterPerks.CLAIM_COLOR, color, (int) days, "self");
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command cmd, String label, String[] args) {
        if (cmd.getName().equalsIgnoreCase("supporter")) {
            if (args.length == 1) return List.of("color");
            if (args.length == 2) return perks.colorNames();
        }
        return List.of();
    }

    /** The text the owner approved (SQ103), with the code and the link clickable. */
    private void showSupport(Player p) {
        String kofi = plugin.getConfig().getString("supporters.kofi-url");
        String code = codeOf(p);
        p.sendMessage(ChatColor.GOLD + "Block4Block is run by one person and paid for by its players.");
        p.sendMessage("A Supporter membership on Ko-fi is USD 5 a month and gives you:");
        p.sendMessage("  " + ChatColor.GOLD + "\u2726" + ChatColor.RESET + " a gold star before your name in chat");
        p.sendMessage("  your name and your claims on the map in a colour you choose (/supporter color)");
        p.sendMessage(ChatColor.GRAY + "That's all it gives: no blocks, no items, no help in raids. Everyone plays by the same rules.");
        TextComponent c = new TextComponent("Your code: ");
        TextComponent codeC = new TextComponent(code);
        codeC.setColor(ChatColor.AQUA);
        codeC.setUnderlined(true);
        codeC.setClickEvent(new ClickEvent(ClickEvent.Action.COPY_TO_CLIPBOARD, code));
        codeC.setHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT, new Text("Click to copy")));
        TextComponent after = new TextComponent(" (click to copy, then paste it into your Ko-fi message so we know it's you)");
        after.setColor(ChatColor.GRAY);
        p.spigot().sendMessage(c, codeC, after);
        TextComponent link = new TextComponent(kofi);
        link.setColor(ChatColor.AQUA);
        link.setUnderlined(true);
        link.setClickEvent(new ClickEvent(ClickEvent.Action.OPEN_URL, kofi));
        link.setHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT, new Text("Open Ko-fi")));
        p.spigot().sendMessage(link);
        // SQ112: a forgotten or mistyped code waits on the owner's dashboard; this tells the player how to get it fixed
        p.sendMessage(ChatColor.GRAY + "Paid without your code, or typed it wrong? Send this code to HasJamOn on Ko-fi and we'll fix it.");
        long until = perks.until(p.getUniqueId(), SupporterPerks.PREFIX);
        if (until == 0) p.sendMessage(ChatColor.GOLD + "You're a Supporter. Thank you!");
        else if (until > 0) p.sendMessage(ChatColor.GOLD + "You're a Supporter until " + new SimpleDateFormat("d MMMM yyyy", Locale.ENGLISH).format(new Date(until)) + ". Thank you!");
    }

    // ---- grants from the request service ---------------------------------------------------------------------

    private void startPolling() {
        if (!plugin.getConfig().getBoolean("supporters.auto-grant")) return;
        String url = plugin.getConfig().getString("kofi-requests.url", plugin.getConfig().getDefaults() != null ? plugin.getConfig().getDefaults().getString("kofi-requests.url", "") : "");
        String secretFile = plugin.getConfig().getString("kofi-requests.secret-file", plugin.getConfig().getDefaults() != null ? plugin.getConfig().getDefaults().getString("kofi-requests.secret-file", "") : "");
        try {
            secret = Files.readString(Path.of(secretFile), StandardCharsets.UTF_8).trim();
        } catch (Exception e) {
            plugin.getLogger().warning("Supporter auto-grant is off: no request-service secret at " + secretFile);
            return;
        }
        int i = url.indexOf("/api/");
        if (secret.isEmpty() || i < 0) { plugin.getLogger().warning("Supporter auto-grant is off: kofi-requests.url or secret missing"); return; }
        base = url.substring(0, i);
        plugin.getLogger().info("Supporter auto-grant: asking " + base + " for new memberships every minute");
        Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::poll, 20L * 20, 20L * 60);
    }

    private void poll() {
        String body;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(base + "/api/plugin/grants").openConnection();
            c.setConnectTimeout(3000);
            c.setReadTimeout(3000);
            c.setRequestProperty("X-B4B-Secret", secret);
            if (c.getResponseCode() != 200) { plugin.getLogger().warning("Supporter grants: the request service said " + c.getResponseCode()); return; }
            try (InputStream in = c.getInputStream()) { body = new String(in.readAllBytes(), StandardCharsets.UTF_8); }
        } catch (Exception e) {
            return;   // the service is down or restarting; the grants wait there
        }
        Matcher m = GRANT.matcher(body);
        while (m.find()) {
            long id = Long.parseLong(m.group(1));
            String code = m.group(2);
            int days = Integer.parseInt(m.group(3));
            Bukkit.getScheduler().runTask(plugin, () -> apply(id, code, days));
        }
    }

    private void apply(long id, String code, int days) {
        // A grant whose report didn't reach the service comes back next minute: report it again, never add twice.
        String done = codes.getString("applied." + id);
        if (done != null) { report(id, true, done, null); return; }
        UUID uuid = playerOf(code);
        if (uuid == null) { report(id, false, null, "unknown code " + code); return; }
        OfflinePlayer p = Bukkit.getOfflinePlayer(uuid);
        long until = perks.extend(p, SupporterPerks.PREFIX, null, days, "ko-fi");
        if (perks.has(uuid, SupporterPerks.CLAIM_COLOR)) perks.extend(p, SupporterPerks.CLAIM_COLOR, null, days, "ko-fi");
        synchronized (this) {
            codes.set("applied." + id, p.getName());
            try { codes.save(file); } catch (IOException e) { plugin.getLogger().severe("Could not save supportcodes.yml: " + e.getMessage()); }
        }
        plugin.getLogger().info("Supporter grant " + id + ": " + p.getName() + " (" + code + ") +" + days + " days");
        Player online = p.getPlayer();
        if (online != null) {
            online.sendMessage(ChatColor.GOLD + "Thank you for supporting Block4Block! Your \u2726 is on"
                    + (until > 0 ? " until " + new SimpleDateFormat("d MMMM yyyy", Locale.ENGLISH).format(new Date(until)) : "") + ".");
            if (!perks.has(uuid, SupporterPerks.CLAIM_COLOR))
                online.sendMessage(ChatColor.GRAY + "Pick your claim colour with /supporter color.");
        }
        report(id, true, p.getName(), null);
    }

    private void report(long id, boolean ok, String player, String reason) {
        String json = "{\"id\":" + id + ",\"ok\":" + ok + (player != null ? ",\"player\":\"" + player.replaceAll("[^A-Za-z0-9_]", "") + "\"" : "")
                + (reason != null ? ",\"reason\":\"" + reason.replaceAll("[^A-Za-z0-9 _-]", "") + "\"" : "") + "}";
        Bukkit.getScheduler().runTaskAsynchronously(plugin, () -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(base + "/api/plugin/grants/done").openConnection();
                c.setRequestMethod("POST");
                c.setConnectTimeout(3000);
                c.setReadTimeout(3000);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setRequestProperty("X-B4B-Secret", secret);
                try (OutputStream o = c.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
                c.getResponseCode();
                c.disconnect();
            } catch (Exception e) {
                plugin.getLogger().warning("Supporter grant " + id + " applied but not reported: " + e.getMessage());
            }
        });
    }
}
