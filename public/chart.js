function point(index, radius) {
  const angle = index * Math.PI / 3 - Math.PI / 2;
  return [350 + Math.cos(angle) * radius, 225 + Math.sin(angle) * radius];
}

function polygon(values) {
  return values.map((value, index) => point(index, value * 27).join(",")).join(" ");
}

export function radar(categories, self, group, id = "chart") {
  const rings = Array.from({ length: 6 }, (_, index) =>
    `<polygon class="grid" points="${polygon(Array(6).fill(index + 1))}"/>`).join("");
  const axes = categories.map((name, index) => {
    const [x, y] = point(index, 162);
    const [lx, ly] = point(index, 190);
    const anchor = index % 3 === 0 ? "middle" : index < 3 ? "start" : "end";
    return `<line class="grid" x1="350" y1="225" x2="${x}" y2="${y}"/>
      <text class="axis-label" x="${lx}" y="${ly}" text-anchor="${anchor}" dominant-baseline="middle">${name}</text>`;
  }).join("");
  const scores = (entries) => entries.map(({ score }) => score);
  const describe = (entries) => categories.map((name, i) =>
    `${name}: ${entries[i].score.toLocaleString("de-CH", { maximumFractionDigits: 2 })}`).join(", ");
  return `<svg viewBox="0 0 700 450" role="img" aria-labelledby="${id}-title ${id}-desc">
    <title id="${id}-title">Bewertungen im Spinnendiagramm</title>
    <desc id="${id}-desc">Skala 1 bis 6.${self ? ` Selbst: ${describe(self)}.` : ""}${group ? ` Gruppe: ${describe(group)}.` : ""}</desc>
    ${rings}${axes}
    ${[1, 2, 3, 4, 5, 6].map((tick) => `<text class="tick" x="357" y="${229 - tick * 27}">${tick}</text>`).join("")}
    ${self ? `<polygon class="series self" points="${polygon(scores(self))}"/>` : ""}
    ${group ? `<polygon class="series group" points="${polygon(scores(group))}"/>` : ""}
  </svg>`;
}
