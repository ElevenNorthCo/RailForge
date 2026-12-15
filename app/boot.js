const splash = document.querySelector("#launchScreen");
const launchStatus = document.querySelector("#launchStatus");
let slow;
function start() {
  clearTimeout(slow);
  slow = setTimeout(() => {
    launchStatus.textContent = "Still preparing the workbench…";
  }, 8000);
  import("./main.js").then(() => {
    clearTimeout(slow);
    launchStatus.textContent = "Workbench ready.";
    // Start the transition on a paint after the renderer and controls have initialized.
    requestAnimationFrame(() => {
      document.querySelector("header").inert = false;
      document.querySelector("#layoutWorkspace").inert = false;
      splash.classList.add("launch-ready");
      setTimeout(() => { splash.hidden = true; }, 240);
    });
  }).catch(() => {
    clearTimeout(slow);
    launchStatus.textContent = "The workbench couldn’t start. Restart RailForge and check that hardware graphics acceleration is available.";
    splash.classList.add("launch-error");
    const retry = document.querySelector("#launchRetry");
    retry.hidden = false;
    retry.onclick = () => location.reload();
    retry.focus();
  });
}
// Give the packaged artwork a paint without making initialization wait on its decode.
requestAnimationFrame(() => requestAnimationFrame(start));
