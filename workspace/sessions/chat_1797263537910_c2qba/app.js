const btn = document.getElementById("greet");
const countEl = document.getElementById("count");
const hintEl = document.getElementById("hint");

let count = 0;
let timer;

btn.addEventListener("click", () => {
  count += 1;
  countEl.textContent = count;
  hintEl.textContent = count === 1 ? "Halo juga! 👋" : `Halo lagi! Kamu sudah menyapa ${count} kali.`;

  hintEl.classList.add("show");
  btn.classList.remove("pulse");
  void btn.offsetWidth;
  btn.classList.add("pulse");

  clearTimeout(timer);
  timer = setTimeout(() => hintEl.classList.remove("show"), 2200);
});
