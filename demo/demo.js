// Demo page behaviour: display switches, markup snippets, the hero boot
// sequence, the dialog and memo examples. The kit itself needs no JavaScript.

const shell = document.body;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Display switches.
for (const button of document.querySelectorAll("[data-set-theme]")) {
  button.addEventListener("click", () => {
    shell.dataset.theme = button.dataset.setTheme;
    for (const other of document.querySelectorAll("[data-set-theme]")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
  });
}

// Glow is opt-in (data-glow="on"); scanlines are opt-out (data-crt="off").
const switchValue = { glow: "on", crt: "off" };
for (const toggle of document.querySelectorAll("[data-toggle]")) {
  const name = toggle.dataset.toggle;
  const apply = () => {
    const wantsAttribute = toggle.checked === (switchValue[name] === "on");
    if (wantsAttribute) shell.dataset[name] = switchValue[name];
    else delete shell.dataset[name];
  };
  toggle.addEventListener("change", apply);
  apply();
}

// URL parameters preset the switches, e.g. ?theme=mono&glow=on&crt=off.
const params = new URLSearchParams(location.search);
document.querySelector(`[data-set-theme="${params.get("theme")}"]`)?.click();
for (const name of ["glow", "crt"]) {
  const toggle = document.querySelector(`[data-toggle="${name}"]`);
  const value = params.get(name);
  if ((value === "on" && !toggle.checked) || (value === "off" && toggle.checked)) toggle.click();
}



// Hero animation skipped: this page has no hero boot screen.

// Dialog example.
for (const opener of document.querySelectorAll("[data-open-dialog]")) {
  opener.addEventListener("click", () => {
    document.getElementById(opener.dataset.openDialog).showModal();
  });
}

const prune = document.getElementById("prune-dialog");

if (prune) {
  prune.addEventListener("close", () => {
    if (prune.returnValue === "prune") {
      sendMemo(
        "Pruning division",
        "Branch 9F pruned. The sandwich could not be saved."
      );
    }
  });
}

// Memo example.
const rack = document.querySelector(".tps-toast-rack");
const memos = [
  ["Records", "Your request has been filed. Expect a reply in four to six eternities."],
  ["Lunch scheduling", "Lunch now begins at 12:00 in all timelines. Please adjust."],
  ["Facilities", "The vending machine on floor 9 is a variant. Do not feed it."],
];
let memoIndex = 0;

function sendMemo(from, text) {
  const memo = document.createElement("div");
  memo.className = "tps-toast";

  const fromLine = document.createElement("span");
  fromLine.className = "tps-toast__from";
  fromLine.textContent = `From: ${from}`;

  const message = document.createElement("p");
  message.textContent = text;

  memo.append(fromLine, message);
  rack.append(memo);

  setTimeout(() => {
    memo.dataset.leaving = "";
    memo.addEventListener("animationend", () => memo.remove(), { once: true });
  }, 5000);
}

document.querySelector("[data-send-memo]").addEventListener("click", () => {
  const [from, text] = memos[memoIndex++ % memos.length];
  sendMemo(from, text);
});
