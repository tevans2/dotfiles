# Mac only: app configs and macOS git settings. Apps themselves come from the Brewfile.
{ config, pkgs, ... }:

let
  link = path: config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/dotfiles/config/${path}";

  # Rhubarb Lip Sync: not in nixpkgs or Homebrew, so the official release, pinned by hash.
  # Intel binary (runs under Rosetta). It finds its res/ folder next to the real binary,
  # so `rhubarb` is a wrapper that execs it in place. Update: bump version, set hash = "", switch, copy the hash.
  rhubarbVersion = "1.14.0";
  rhubarbRelease = pkgs.fetchzip {
    url = "https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v${rhubarbVersion}/Rhubarb-Lip-Sync-${rhubarbVersion}-macOS.zip";
    hash = "sha256-WqbU/yPx0/Qf5gRYdSKw4VSDNAeHSnALsRYUtwDnvrU=";
  };
  rhubarb = pkgs.writeShellScriptBin "rhubarb" ''exec ${rhubarbRelease}/rhubarb "$@"'';
in
{
  # Mac-only command-line tools (cross-platform ones go in packages.nix)
  home.packages = with pkgs; [
    bitwarden-cli # `bw`: vault from the terminal; deliberately not on servers
    rhubarb # lip-sync data from audio, for Blender (see above)
    rsync # modern rsync (macOS ships openrsync); used by agent-history-backup
  ];

  # Nightly agent-history backup to thinker (config/scripts/agent-history-backup; receiver in the
  # homelab repo, modules/nixos/agent-history.nix). launchd runs a missed run when the Mac wakes.
  launchd.agents.agent-history-backup = {
    enable = true;
    config = {
      ProgramArguments = [ "${config.home.homeDirectory}/.config/scripts/agent-history-backup" ];
      StartCalendarInterval = [ { Hour = 2; Minute = 30; } ];
      StandardOutPath = "${config.home.homeDirectory}/Library/Logs/agent-history-backup.log";
      StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/agent-history-backup.log";
      ProcessType = "Background";
      LowPriorityIO = true;
    };
  };

  xdg.configFile = {
    "aerospace".source = link "aerospace";
    "aerospace-swipe".source = link "aerospace-swipe";
    "raymarch".source = link "raymarch";
    # Herdr.app writes its own files into ~/.config/herdr-app, so only ours are linked.
    "herdr-app/keys.json".source = link "herdr-app/keys.json";
    "herdr-app/layouts/zen.json".source = link "herdr-app/layouts/zen.json";
    "herdr-app/themes/ghostty.json".source = link "herdr-app/themes/ghostty.json";
    "herdr-app/mods/bonsai".source = link "herdr-app/mods/bonsai";
    "ghostty".source = link "ghostty";
    "kitty".source = link "kitty";
    "sioyek".source = link "sioyek";
  };

  programs.git.settings = {
    credential.helper = "osxkeychain";
    pager.diff = "diffnav";
  };
}
