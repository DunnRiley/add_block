const url = new URLSearchParams(location.search).get("url");
document.getElementById("blocked-url").textContent = url || "";
document.getElementById("back").onclick = () => history.back();
