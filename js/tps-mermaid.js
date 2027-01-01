// Mermaid helper for TPS UI. Pairs with css/tps-mermaid.css. MIT licensed.
//
//   <script src="vendor/mermaid/mermaid.min.js"></script>
//   <script type="module">
//     import { tpsMermaid } from "./js/tps-mermaid.js";
//     tpsMermaid(window.mermaid);
//   </script>
//
// Mermaid sizes each box from the font in its config, not from CSS, so the
// helper passes it the kit's terminal font and waits for that font to load.
// Without that wait, boxes are sized for a fallback font and labels overflow.

export async function tpsMermaid(mermaid, options = {}) {
  const { selector = ".tps pre.mermaid", flowchart, ...config } = options;
  const shell = document.querySelector(".tps") ?? document.documentElement;
  const font = getComputedStyle(shell).getPropertyValue("--tps-font-terminal").trim() || "monospace";

  // Turn off Mermaid's own render-on-load first, so nothing draws with the
  // wrong font while the helper waits.
  mermaid.initialize({ startOnLoad: false });

  try {
    await document.fonts.load(`16px ${font}`);
  } catch {
    // An unloadable font is not fatal; Mermaid measures the fallback instead.
  }

  mermaid.initialize({
    startOnLoad: false,
    theme: "base",
    fontFamily: font,
    fontSize: 16,
    flowchart: { curve: "basis", ...flowchart },
    ...config,
  });

  await mermaid.run({ querySelector: selector });

  // Topaz is a pixel font and blurs when scaled, so draw each diagram at its
  // natural size. A diagram wider than its box scrolls sideways instead.
  for (const svg of document.querySelectorAll(`${selector} > svg`)) {
    const width = svg.viewBox.baseVal?.width;
    if (width) {
      svg.style.width = `${width}px`;
      svg.style.maxWidth = "none";
    }
    // A scrolling box needs keyboard focus, or keyboard users cannot scroll it.
    const box = svg.parentElement;
    if (box.scrollWidth > box.clientWidth && !box.hasAttribute("tabindex")) box.tabIndex = 0;
  }
}
