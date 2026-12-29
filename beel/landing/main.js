/* The logo as the app draws it (Beel/UI/LogoAnimation.swift): a receipt prints, then curls into the b. */
const logo = (() => {
  const start = 505, left = 271.5, right = 441.5, foldAt = 0.2;
  const outer = [
    [left, start, left, 533, left, 562, left, 590], [left, 590, left, 754.9, 397.8, 822.8, 510, 822.8],
    [510, 822.8, 648.1, 822.8, 755, 717.6, 755, 578], [755, 578, 755, 459.5, 671.6, 357, 535, 357],
    [535, 357, 523, 357, 487.6, 355.8, right, 375], [right, 385, right, 402.1, 432.6, 437, 373.5, 472.5],
    [373.5, 472.5, 271, 528.6, left, 581, left, 602],
  ];
  const inner = [
    [430, 509, 399.5, 531.6, 392.8, 562.5, 392.8, 585], [392.8, 585, 392.8, 639.7, 435.7, 693, 516, 693],
    [516, 693, 617.8, 693, 638.7, 618.6, 638.7, 588], [638.7, 588, 638.7, 547.5, 620, 491, 518, 491],
    [518, 491, 485.5, 491, 453.8, 496.4, 430, 509],
  ];
  const crossing = [430, 509, 356.5, 534.4, 278.4, 566.7, 276.3, 646];
  const folds = [[466, 685, 526.9, 718.4, 576.9, 716, 590, 716], [590, 716, 680.9, 716, 746.2, 659.4, 750.1, 629]];
  const back = (c) => [c[6], c[7], c[4], c[5], c[2], c[3], c[0], c[1]];
  const at = (c, t) => {
    const u = 1 - t, [i, j, k, l] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [i * c[0] + j * c[2] + k * c[4] + l * c[6], i * c[1] + j * c[3] + k * c[5] + l * c[7]];
  };
  const outline = (curves) => `M${curves[0][0]} ${curves[0][1]}` + curves.map((c) => `L${c[0]} ${c[1]}C${c.slice(2).join(" ")}`).join("") + "Z";
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  const cream = outline([outer[0], outer[1], [510, 822.8, 630.7, 822.8, 727.6, 742.4, 750.1, 629], back(folds[1]), back(folds[0]),
    back([392.8, 585, 392.8, 626.9, 418, 668.1, 466, 685]), back(inner[0]), [430, 509, 430, 505, 430, 500, 430, 495], [left + 2, 495, left + 2, 498, left + 2, 502, left, start]]);
  const lilac = outline([[750.1, 629, 753.3, 612.6, 755, 595.6, 755, 578], ...outer.slice(3), [271.5, 602, 271.5, 617, 273.5, 632, 276.3, 646],
    back(crossing), back(inner[4]), back(inner[3]), back(inner[2]), back([466, 685, 480.6, 690.1, 497.3, 693, 516, 693]), ...folds]);

  // Matching points on both edges, evenly spread along the ribbon's middle.
  const steps = 24, parts = Array.from({ length: steps }, (_, i) => (i + 1) / steps);
  const points = (curves) => [curves[0].slice(0, 2), ...curves.flatMap((c) => parts.map((t) => at(c, t)))];
  const across = Array.from({ length: 2 * steps }, (_, i) => at(crossing, (i + 1) / (2 * steps)));
  const outs = points(outer), ins = [...points(inner), ...across];
  const raw = outs.map((p, i) => [p, ins[i]]), lengths = [0];
  for (let i = 1; i < raw.length; i++) {
    const [a, b] = [raw[i - 1], raw[i]];
    lengths.push(lengths[i - 1] + Math.hypot(b[0][0] + b[1][0] - a[0][0] - a[1][0], b[0][1] + b[1][1] - a[0][1] - a[1][1]));
  }
  let index = 0;
  const rungs = Array.from({ length: 161 }, (_, step) => {
    const target = (lengths.at(-1) * step) / 160;
    while (index < raw.length - 2 && lengths[index + 1] < target) index++;
    const t = Math.min(1, (target - lengths[index]) / Math.max(0.001, lengths[index + 1] - lengths[index]));
    return [mix(raw[index][0], raw[index + 1][0], t), mix(raw[index][1], raw[index + 1][1], t)];
  });
  const reveal = (progress, from) => {
    if (progress >= 1) return "M0 0H1024V1024H0Z";
    if (progress <= from) return "";
    const head = progress * 160, whole = Math.floor(head), kept = rungs.slice(Math.round(from * 160), whole + 1);
    if (whole < 160) kept.push([mix(rungs[whole][0], rungs[whole + 1][0], head - whole), mix(rungs[whole][1], rungs[whole + 1][1], head - whole)]);
    if (!from) kept.unshift(kept[0].map(([x, y]) => [x, y - 12]));
    const pushed = (p, q) => { const d = Math.max(1, Math.hypot(p[0] - q[0], p[1] - q[1])); return [p[0] + ((p[0] - q[0]) / d) * 3, p[1] + ((p[1] - q[1]) / d) * 3]; };
    return "M" + [...kept.map(([o, i]) => pushed(o, i)), ...kept.map(([o, i]) => pushed(i, o)).reverse()].map((p) => p.map((n) => n.toFixed(1)).join(" ")).join("L") + "Z";
  };
  const stem = (drop, bent) => {
    const low = 235 + drop, high = 196 + drop, bottom = start + 1;
    if (low >= bottom) return "";
    const corners = [[left, low, 14], [313, high, 15], [356.5, low + 2, 11], [400, high, 15], [right, low, 14]];
    let d = `M${left} ${bottom}`, last = [left, bottom];
    corners.forEach(([x, y, r], i) => {
      const next = corners[i + 1] ?? [right, bottom], toward = (p) => { const l = Math.hypot(p[0] - x, p[1] - y), k = Math.min(r, l / 2) / l; return [x + (p[0] - x) * k, y + (p[1] - y) * k]; };
      d += `L${toward(last).join(" ")}Q${x} ${y} ${toward(next).join(" ")}`;
      last = [x, y];
    });
    return d + (bent > 0 && drop === 0 ? `L${right} 420Q${right} 480 ${right - 12 * bent} ${bottom}Z` : `L${right} ${bottom}Z`);
  };

  let count = 0;
  return (svg) => {
    const id = `ribbon${count++}`;
    svg.setAttribute("viewBox", "205 190 616 650");
    svg.innerHTML = `<clipPath id="${id}a"><path/></clipPath><clipPath id="${id}b"><path/></clipPath><path class="stem" fill="#FDF5EA"/><g fill="#17014A"><rect x="304" height="19" rx="9.5"/><rect x="304" height="19" rx="9.5"/></g>
      <path d="${cream}" fill="#FDF5EA" clip-path="url(#${id}a)"/><path d="${lilac}" fill="#B285FC" clip-path="url(#${id}b)"/>`;
    const [clipA, clipB] = svg.querySelectorAll("clipPath path"), body = svg.querySelector(".stem"), lines = svg.querySelectorAll("rect");
    const draw = (printed, written, curled) => {
      const drop = (1 - printed) * (start - 196);
      body.setAttribute("d", stem(drop, Math.min(1, curled * 6)));
      [[291.5, 106, written * 1.5], [333, 84, written * 1.5 - 0.5]].forEach(([y, width, part], i) => {
        const length = width * Math.min(1, Math.max(0, part));
        lines[i].setAttribute("y", y + drop);
        lines[i].setAttribute("width", length > 0 && y + drop + 19 < start ? Math.max(19, length) : 0);
      });
      clipA.setAttribute("d", reveal(curled, 0));
      clipB.setAttribute("d", reveal(curled, foldAt));
    };
    draw(1, 1, 1);
    let frame = 0;
    const part = (now, from, length) => Math.min(1, Math.max(0, (now - from) / length));
    const soft = (t) => 1 - (1 - t) ** 2, both = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
    const play = () => new Promise((done) => {
      cancelAnimationFrame(frame);
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { draw(1, 1, 1); return done(); }
      const began = performance.now();
      const tick = (now) => {
        const ms = now - began;
        draw(soft(part(ms, 80, 420)), soft(part(ms, 280, 300)), both(part(ms, 520, 680)));
        if (ms < 1220) frame = requestAnimationFrame(tick); else done();
      };
      draw(0, 0, 0);
      frame = requestAnimationFrame(tick);
    });
    return { play };
  };
})();

document.querySelectorAll("[data-logo]").forEach(logo);

/* The closing logo draws itself when it comes into view, and again on a tap. */
{
  const button = document.querySelector("#closing-logo"), drawing = logo(button.querySelector("svg"));
  button.addEventListener("click", drawing.play);
  const seen = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) { seen.disconnect(); drawing.play(); }
  }, { threshold: 0.6 });
  seen.observe(button);
}

/* Try it: a scanned dinner, split by who had what, with the app's own rules (Shared/LineSplit.swift). */
{
  const form = document.querySelector("#try"), people = [...form.querySelectorAll("#people button")], everyone = people.map((_, i) => i);
  const added = form.querySelector("#added"), drawing = logo(added.querySelector("svg")), total = 154_000;
  const lines = [...form.querySelectorAll("#lines [data-cents]")].map((row) => ({
    row, cents: Number(row.dataset.cents), had: new Set([...row.dataset.had].map(Number)), // Empty means everyone.
    button: row.querySelector(".line"), who: row.querySelector(".who"), picks: [...row.querySelectorAll(".pick button")],
  }));
  let open = lines.find((line) => line.button.getAttribute("aria-expanded") === "true"), selected = null;

  const money = (cents) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  /** Splits by weight, exact to the cent: the largest remainders get the spare ones. */
  const weighted = (cents, weights) => {
    const sum = weights.reduce((a, b) => a + b, 0), exact = weights.map((weight) => (cents * weight) / sum), shares = exact.map(Math.floor);
    const spare = cents - shares.reduce((a, b) => a + b, 0);
    exact.map((value, i) => [value - shares[i], i]).sort((a, b) => b[0] - a[0]).slice(0, spare).forEach(([, i]) => shares[i]++);
    return shares;
  };
  /** The first to claim one of everyone's lines has it alone. */
  const tap = (line, person) => {
    if (!line.had.delete(person)) line.had.add(person);
    if (line.had.size === everyone.length) line.had.clear();
  };
  const show = () => {
    const had = everyone.map(() => 0);
    for (const line of lines) {
      const theirs = line.had.size ? line.had : new Set(everyone);
      weighted(line.cents, everyone.map((i) => (theirs.has(i) ? 1 : 0))).forEach((part, i) => { had[i] += part; });
      line.button.setAttribute("aria-expanded", line === open);
      line.row.classList.toggle("lit", line === open || line.had.has(selected));
      line.picks.forEach((pick, i) => pick.setAttribute("aria-pressed", line.had.has(i)));
      if (line.had.size) line.who.replaceChildren(...everyone.filter((i) => line.had.has(i)).map((i) => people[i].querySelector(".face").cloneNode(true)));
      else line.who.textContent = form.dataset.everyone;
    }
    const shares = weighted(total, had);
    people.forEach((person, i) => {
      person.setAttribute("aria-pressed", i === selected);
      person.querySelector("b").textContent = money(shares[i]);
    });
  };
  people.forEach((person, i) => person.addEventListener("click", () => { selected = selected === i ? null : i; open = null; show(); }));
  for (const line of lines) {
    line.button.addEventListener("click", () => {
      if (selected === null) open = open === line ? null : line; else tap(line, selected);
      show();
    });
    line.picks.forEach((pick, i) => pick.addEventListener("click", () => { tap(line, i); show(); }));
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (added.classList.contains("on")) return;
    added.querySelector("b").textContent = money(total);
    added.querySelector("span").textContent = "";
    added.classList.add("on");
    await drawing.play();
    added.querySelector("span").textContent = form.dataset.done;
    added.classList.add("closed");
    setTimeout(() => added.classList.remove("on", "closed"), 1700);
  });
  show();
}
