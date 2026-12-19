// Footprint grid: each cell = bid x ask (sells x buys). Green = buyers lead, red = sellers lead.
// Usage: renderFootprint(document.getElementById("fp"), candles)  // candles from /api/lab/footprint?mint=...
function renderFootprint(el, candles) {
  el.innerHTML = "";
  el.style.cssText = "display:flex;gap:6px;overflow-x:auto;font:12px monospace;padding:6px";
  const fmt = n => n >= 1000 ? (n / 1000).toFixed(1) + "k" : Math.round(n);
  for (const c of candles) {
    const col = document.createElement("div");
    col.style.cssText = "min-width:92px;text-align:center";
    const up = c.delta >= 0;
    const head = document.createElement("div");
    head.innerHTML = `<b style="color:${up ? "#2e9e4f" : "#d33"}">Δ ${fmt(c.delta)}</b><br>Σ ${fmt(c.total)}`;
    col.appendChild(head);
    for (const l of c.levels) {
      const row = document.createElement("div");
      const buy = l.ask > l.bid;
      const strong = l.imb === "buy" ? 0.85 : l.imb === "sell" ? 0.85 : 0.35;
      row.style.cssText = `padding:2px 4px;margin:1px 0;color:#111;background:${buy ? `rgba(46,158,79,${strong})` : `rgba(211,51,51,${strong})`};` +
        (l.price === c.poc ? "outline:2px solid #000;" : "");
      row.title = "price " + l.price + (l.imb ? " · " + l.imb + " imbalance" : "");
      row.textContent = `${fmt(l.bid)}x${fmt(l.ask)}`;
      col.appendChild(row);
    }
    const sig = c.stacked.buy ? "STACKED BUY" : c.stacked.sell ? "STACKED SELL" : "";
    const foot = document.createElement("div");
    foot.innerHTML = `Σ ${fmt(c.total)}<br>Δ ${fmt(c.delta)}<br><small>${sig}</small>`;
    col.appendChild(foot);
    el.appendChild(col);
  }
}
