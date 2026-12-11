// A cbonsai tree that shows what the agents are doing, like a pet: one tree a day,
// and its look follows the agents.
//   nothing running    bare branches (winter)
//   agents working     leaves rustle
//   finished, unseen   a pink blossom per agent, until you look
//   waiting on you     red leaves, one falling into the pot
// Clicking the tree, or Cmd+Y ("bonsai.go"), goes to the agent that needs you most.
// All motion is native (.loop / .frames): render only runs when agents change.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, exec, run, theme, nextCommand, setBadge } from "herdr";

const COLS = 44, ROWS = 30;            // the grid cbonsai draws into
const LIFE = 30, MULT = 3;             // one grown tree, the same all day
const C = { leaf: "#8fbf6a", leaf2: "#b5d98a", wood: "#b08a5a", wood2: "#7d6142", pot: "#5c5c5c",
            red: "#ff6b6b", bloom: "#f2a7c3" };
const urgency = { blocked: 2, done: 1 };
const FALL_MS = 260;                   // one row per frame

const today = () => new Date().toLocaleDateString("sv");          // 2026-12-10
const seedFor = day => Number(day.replaceAll("-", "")) % 100000;

// A small seeded shuffle, so blossoms and red leaves land on the same leaves all day.
function shuffled(list, seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// cbonsai -p writes cursor moves, not lines: replay them onto a grid.
function replay(out) {
  const g = Array.from({ length: ROWS }, () => Array(COLS).fill(" "));
  let y = 0, x = 0;
  const put = c => { if (y >= 0 && y < ROWS && x >= 0 && x < COLS) g[y][x] = c; x++; };
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (c === "\x1b") {
      if (out[i + 1] === "(" || out[i + 1] === ")") { i += 2; continue; }
      if (out[i + 1] !== "[") { i++; continue; }
      let j = i + 2, p = "";
      while (j < out.length && /[0-9;?-]/.test(out[j])) p += out[j++];
      if (p === "?1049" && out[j] === "l") break;   // leaving the alternate screen: done
      const n = p.split(";").map(v => parseInt(v.replace("?", ""), 10));
      const a = Number.isNaN(n[0]) ? 1 : n[0];
      switch (out[j]) {
        case "H": case "f": y = (n[0] || 1) - 1; x = (n[1] || 1) - 1; break;
        case "A": y -= a; break;
        case "B": y += a; break;
        case "C": x += a; break;
        case "D": x -= a; break;
        case "G": x = a - 1; break;
        case "d": y = a - 1; break;
      }
      i = j;
    } else if (c === "\b") x--;
    else if (c === "\r") x = 0;
    else if (c === "\n") y++;
    else if (c >= " ") put(c);
  }
  let lines = g.map(r => r.join("").replace(/\s+$/, ""));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  const w = Math.max(...lines.map(l => l.length - ind));
  return lines.map(l => l.slice(ind).padEnd(w));
}

// Every agent's state, including helpers (sub-agents) that have no pane of their own:
// those aren't in agents(), so they come from terminals() and count for the
// top-level agent they belong to, which is where a click takes you.
// As the agents list does: a helper's error counts as blocked, its done as idle.
function states() {
  const list = agents();
  const listed = new Map(list.map(a => [a.address, a]));
  const terms = new Map(terminals().map(k => [k.address, k]));
  const owner = addr => {
    for (let k = terms.get(addr), n = 0; k && n < 20; k = terms.get(k.parent), n++)
      if (listed.has(k.address)) return listed.get(k.address);
    return listed.get(addr) ?? null;
  };
  const out = list.map(a => ({ status: a.status, target: a.address, space: a.space_name, since: a.since ?? 0 }));
  for (const k of terms.values()) {
    if (!k.parent || k.state !== "live" || listed.has(k.address)) continue;
    const status = k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status;
    const a = owner(k.parent);
    if (a && (status === "blocked" || status === "working"))
      out.push({ status, target: a.address, space: a.space_name, since: a.since ?? 0 });
  }
  return out;
}

function neediest(all = states()) {
  return all.filter(a => urgency[a.status])
    .sort((a, b) => urgency[b.status] - urgency[a.status] || b.since - a.since)[0] ?? null;
}

const nb = s => s.replaceAll(" ", " ");

export default class Bonsai extends View {
  init(_props, cx) {
    this.lines = null;
    this.day = null;
    cx.spawn(async cx => { for (;;) if (await nextCommand() === "go") this.go(); });
    // Data, not animation: a new tree after midnight.
    cx.timer.every(60_000, next => { if (this.day !== today()) next.notify(); });
  }

  draw(cx) {
    const day = today();
    if (this.day === day) return;
    this.day = day;
    cx.spawn(async cx => {
      const r = await exec("env", ["TERM=xterm-256color", `LINES=${ROWS}`, `COLUMNS=${COLS}`,
        "cbonsai", "-p", "-s", String(seedFor(day)), "-L", String(LIFE), "-M", String(MULT), "-b", "1"]).catch(() => null);
      this.lines = r?.code === 0 ? replay(r.stdout) : null;
      if (this.lines) {
        const leaves = [];
        this.lines.forEach((l, y) => [...l].forEach((c, x) => { if (c === "&" && y < this.lines.length - 4) leaves.push([x, y]); }));
        this.order = shuffled(leaves, seedFor(day));
      }
      cx.notify();
    });
  }

  go() { const a = neediest(); if (a) run("agent.focus", { terminal: a.target }); }

  // One cell's look: what it shows, its colour, and any native motion.
  tree(state) {
    const lines = this.lines, potFrom = lines.length - 4;
    const special = new Map();                       // "x,y" -> {ch, col}
    const key = (x, y) => `${x},${y}`;
    const blooms = this.order.slice(0, Math.min(state.done, 6));
    const reds = this.order.slice(6, 6 + Math.min(state.blocked * 4, 16));
    for (const [x, y] of blooms) special.set(key(x, y), { ch: "@", col: C.bloom });
    for (const [x, y] of reds) special.set(key(x, y), { ch: "&", col: C.red });

    // The falling leaf: the cells under the lowest red leaf, down to the pot rim,
    // each showing "&" on its own frame of one shared clock.
    const fall = new Map();
    if (reds.length) {
      const [fx, fy] = [...reds].sort((a, b) => b[1] - a[1])[0];
      const path = [];
      for (let y = fy + 1; y < potFrom; y++) if (lines[y][fx] === " ") path.push(y);
      const n = path.length + 6;                     // a pause on the rim before the next one
      path.forEach((y, i) => fall.set(key(fx, y), Array.from({ length: n }, (_, k) => k === i ? "&" : " ")));
    }

    return lines.map((l, y) => {
      const cells = [];
      let run = null;                                // merge plain cells into runs
      const flush = () => { if (run) cells.push(div().text_color(run.col).child(nb(run.text))); run = null; };
      for (let x = 0; x < l.length; x++) {
        const c = l[x], k = key(x, y);
        if (fall.has(k)) { flush(); cells.push(div().text_color(C.red).frames(fall.get(k), FALL_MS).child(" ")); continue; }
        if (special.has(k)) {
          flush();
          const s = special.get(k);
          let el = div().text_color(s.col).child(s.ch);
          if (s.ch === "@") el = el.loop("opacity", { from: 0.55, to: 1, period: 2400 });
          cells.push(el); continue;
        }
        if (c === "&" && y < potFrom) {
          flush();
          if (!state.awake) { cells.push(div().child(" ")); continue; }      // winter: bare
          let el = div().text_color((x + y) % 3 ? C.leaf : C.leaf2).child("&");
          if (state.working) el = el.loop("opacity", { from: 0.5, to: 1, period: 1400 + ((x * 37 + y * 101) % 1300) });
          cells.push(el); continue;
        }
        const col = c === " " ? "#00000000" : y >= potFrom ? C.pot : (x * 7 + y) % 4 ? C.wood : C.wood2;
        if (run && run.col === col) run.text += c; else { flush(); run = { col, text: c }; }
      }
      flush();
      return h_flex().children(cells);
    });
  }

  render(cx) {
    const t = theme();
    this.draw(cx);
    const all = states();
    const count = s => all.filter(a => a.status === s).length;
    const state = { working: count("working"), done: count("done"), blocked: count("blocked") };
    state.awake = state.working + state.done + state.blocked > 0;
    setBadge(state.blocked ? String(state.blocked) : null);

    // One quiet line for whoever needs you most.
    const need = neediest(all);
    const say = need?.status === "blocked" ? [`${need.space} needs you`, C.red]
      : need?.status === "done" ? [`${need.space} finished`, C.bloom]
      : state.working ? [`${state.working} working`, t.dim] : ["", t.dim];

    const art = this.lines
      ? v_flex().font_family("JetBrains Mono").text_size(9).line_height("11px").children(this.tree(state))
      : div().text_color(t.dim).child(this.day ? "cbonsai not found" : "");
    return v_flex().id("bonsai").size_full().items_center().justify_end().gap(8).pb(12)
      .when(need !== null, el => el.cursor_pointer())
      .on_click(() => this.go())
      .child(art)
      .child(div().h("16px").text_size(11).font_family("JetBrains Mono").text_color(say[1]).child(say[0]));
  }
}
