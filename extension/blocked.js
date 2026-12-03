// Blocked-page: show which sprint is running and how long is left.

function refresh() {
  chrome.runtime.sendMessage({ type: "get-status" }, (resp) => {
    if (chrome.runtime.lastError || !resp || !resp.status) return;
    const st = resp.status;
    if (st.state === "focus") {
      document.getElementById("detail").textContent =
        `Sprint ${st.sprint.id}: ${st.sprint.name} is running. This site can wait.`;
      document.getElementById("mins").textContent = Math.ceil(
        st.secondsLeft / 60
      );
    } else {
      // Focus just ended; the block is lifting; let them through.
      document.getElementById("detail").textContent =
        "Focus just ended. You're free to go.";
      document.getElementById("mins").textContent = "0";
    }
  });
}

document.getElementById("btn-back").addEventListener("click", () => {
  history.back();
});

refresh();
setInterval(refresh, 30000);
