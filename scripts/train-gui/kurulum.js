// First run: connect an account, fetch its games, review the latest ones so there is something to train on.
import { $, api, accountMenu, forgetPageState, TEMPO } from "/common.js";

const only = (id) => { for (const s of ["account", "pick", "run"]) $(s).hidden = s !== id; };
const fail = (e) => { $("error").textContent = e.message; };

function pick(a) {
  $("who").textContent = `${[a.chesscom, a.lichess].filter(Boolean).join(" ve ")}: ${a.total} oyun bulundu, ${a.reviewed} tanesi incelenmiş.`;
  $("tempo").replaceChildren(...Object.entries(a.classes).sort((x, y) => y[1] - x[1]).map(([k, n]) => new Option(`${TEMPO[k] ?? k} (${n} oyun)`, k, false, k === a.main)));
  $("start").disabled = !a.total;
  $("back").hidden = !a.reviewed;
  if (!a.total) $("who").textContent += " Önce birkaç oyun oyna.";
  only("pick");
}

$("account").onsubmit = async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  $("connect").disabled = true;
  $("connect").textContent = "Oyunların geliyor, birkaç dakika sürebilir…";
  try {
    const a = await api("connect", { chesscom: $("chesscom").value, lichess: $("lichess").value });
    forgetPageState();
    history.replaceState(null, "", "/kurulum");
    await accountMenu($("acct"));
    pick(a);
  } catch (err) { fail(err); }
  $("connect").disabled = false;
  $("connect").textContent = "Oyunlarımı getir";
};

$("pick").onsubmit = async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  only("run");
  try {
    const { games } = await api("games", { time_class: $("tempo").value, limit: Number($("count").value) });
    const todo = games.filter((g) => !g.me);
    let done = games.length - todo.length, skipped = 0;
    const draw = () => {
      $("bar").style.width = `${(100 * done) / games.length}%`;
      $("progress").textContent = `${done} / ${games.length} oyun`;
      $("train").hidden = $("look").hidden = done - skipped === 0;
    };
    draw();
    for (const g of todo) {
      // One odd game must not stop the rest.
      try { await api("review", { id: g.id }); } catch (err) { if (++skipped === todo.length) throw err; }
      done++;
      draw();
    }
    $("run-title").textContent = "Hazır!";
    $("leave").hidden = true;
    if (skipped) $("progress").textContent += `, ${skipped} tanesi incelenemedi`;
  } catch (err) { fail(err); }
};

try {
  const a = await api("account");
  const connected = Boolean(a.chesscom || a.lichess);
  await accountMenu($("acct"));
  if (connected && location.hash !== "#ekle") pick(a);
  else {
    if (connected) $("account-title").textContent = "Yeni hesap ekle";
    $("cancel").hidden = !connected;
    only("account");
  }
} catch (e) { fail(e); }
window.addEventListener("hashchange", () => location.reload());
