# Zoxide + fzf interactive directory picker
c() {
  if [ $# -eq 0 ]; then
    cd ~
    return
  fi
  local dir
  dir="$(zoxide query -l -- "$*" | fzf)" || return
  cd "$dir"
}

# Switch AWS profile and verify the active caller identity.
awsp() {
  if [ $# -ne 1 ]; then
    print -u2 "usage: awsp <profile>"
    return 2
  fi

  export AWS_PROFILE="$1"
  aws sts get-caller-identity
}

# Clearing keeps what was on screen in the scrollback. herdr erases the screen on ESC[2J instead of
# saving it (Ghostty and tmux save it), so first scroll it all up into the history with blank lines.

# Ctrl+L: snap current command to top without nuking terminal scrollback
snap_to_top_widget() {
  repeat $LINES print
  zle clear-screen
}
zle -N snap_to_top_widget

# clear: the same, and never the ESC[3J that deletes the scrollback (`command clear` still does)
clear() {
  repeat ${LINES:-$(tput lines)} print
  print -n '\e[H\e[2J'
}

# ssh/mosh to a server: tint the terminal in the server's colour while connected, so it never looks
# like the Mac. Ghostty: the window background (OSC 11) and title; inside tmux: just this pane.
# Reset when the connection ends, even if it drops. Add a server: one line in _host_tint.
_host_tint() {
  case $1 in
    thinker | thinker.*) print '#1f1611' ;; # bronze-black
  esac
}
_with_tint() {
  local cmd=$1 tint="" host="" a
  shift
  for a in "$@"; do
    tint=$(_host_tint "${a#*@}")
    [[ -n $tint ]] && { host=${a#*@}; break; }
  done
  if [[ -z $tint || ! -t 1 ]]; then command "$cmd" "$@"; return; fi
  if [[ -n $TMUX ]]; then
    tmux select-pane -t "$TMUX_PANE" -P "bg=$tint"
  else
    printf '\e]11;%s\a\e]2;%s\a' "$tint" "${host%%.*}"
  fi
  command "$cmd" "$@"
  local rc=$?
  if [[ -n $TMUX ]]; then tmux select-pane -t "$TMUX_PANE" -P 'bg=default'; else printf '\e]111\a'; fi
  return $rc
}
ssh() { _with_tint ssh "$@"; }
mosh() { _with_tint mosh "$@"; }

# A Chromium window on Nimble's network through thinker's VPN (the Mac's own VPN and Tailscale
# don't get on). Its own profile (~/.chromium-nimble) goes through an SSH SOCKS tunnel to thinker,
# names included; the rest of the Mac is untouched.
#   nimble-browser [url...]   open it (starts the tunnel if needed; warns if thinker's VPN is down)
#   nimble-browser stop       close the tunnel
nimble-browser() {
  local port=${NIMBLE_SOCKS_PORT:-1080}
  if [[ $1 == stop ]]; then
    pkill -f "ssh .*-D (127.0.0.1:)?$port .*thinker" && print "nimble-browser: tunnel closed" \
      || print "nimble-browser: no tunnel"
    return
  fi
  # Reuse any tunnel already listening on the port (e.g. a hand-started `ssh -N -D 1080 thinker`)
  if ! nc -z 127.0.0.1 $port 2>/dev/null; then
    command ssh -f -N -D 127.0.0.1:$port -o ExitOnForwardFailure=yes \
      -o ServerAliveInterval=30 -o ServerAliveCountMax=3 thinker || return
  fi
  command ssh -o ConnectTimeout=5 thinker nimble-env status 2>/dev/null | grep -q '^vpn  up' \
    || print -u2 "nimble-browser: thinker's VPN is down: send 'vpn <code>' to the nimble ntfy topic"
  open -na Chromium --args --user-data-dir="$HOME/.chromium-nimble" \
    --proxy-server="socks5://127.0.0.1:$port" \
    --host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1" "$@"
}


# thinker's Nimble AWS VPN (homelab modules/nixos/nimble-awsvpn.nix). Sign-in is SAML in this Mac's
# browser: AWS sends the browser back to 127.0.0.1:35001, which this forwards to thinker.
#   awsvpn        connect (opens the sign-in page, waits until connected)
#   awsvpn off    disconnect
#   awsvpn status
awsvpn() {
  local fwd="ssh -f -N -o ExitOnForwardFailure=yes -L 35001:127.0.0.1:35001 thinker" url="" i
  case $1 in
    off) command ssh thinker 'sudo -n "$(readlink -f "$(command -v nimble-awsvpn-stop)")"'; return ;;
    status) command ssh thinker systemctl is-active nimble-awsvpn; return ;;
  esac
  pkill -f "$fwd" 2>/dev/null
  command $=fwd || { print -u2 "awsvpn: can't forward port 35001 (quit the AWS VPN Client app, and disconnect it)"; return 1; }
  command ssh thinker 'sudo -n "$(readlink -f "$(command -v nimble-awsvpn-start)")"' || { pkill -f "$fwd"; return 1; }
  for i in {1..30}; do
    url=$(command ssh thinker cat /run/nimble-awsvpn/url 2>/dev/null) && [[ -n $url ]] && break
    sleep 2
  done
  if [[ -z $url ]]; then
    print -u2 "awsvpn: no sign-in page; see: ssh thinker journalctl -u nimble-awsvpn -n 20"
    pkill -f "$fwd"; return 1
  fi
  open "$url"
  print "awsvpn: sign in in the browser…"
  for i in {1..180}; do
    case $(command ssh thinker systemctl is-active nimble-awsvpn 2>/dev/null) in
      active) print "awsvpn: connected"; pkill -f "$fwd"; return 0 ;;
      failed|inactive) print -u2 "awsvpn: failed; see: ssh thinker journalctl -u nimble-awsvpn -n 20"
        pkill -f "$fwd"; return 1 ;;
    esac
    sleep 2
  done
  pkill -f "$fwd"; print -u2 "awsvpn: timed out"; return 1
}
