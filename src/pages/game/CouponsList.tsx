// src/pages/game/CouponsList.tsx
// 獲得クーポンの一覧。1枚ずつ、報酬詳細と同じチケットの形で見せる。
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import SiteFooter from "../../components/SiteFooter";
import SiteHeader from "../../components/SiteHeader";
import { GAME_KINDS, REWARD_TARGET_LABEL } from "./lib/arcadeApi";
import { getCouponStatus, type CouponStatusResult } from "./lib/couponApi";
import { readCoupons } from "./lib/rewards";
import GameArt from "./ui/GameArt";
import "./RewardDetail.css";
import "./CouponsList.css";

function until(s?: string | null) {
  const d = s ? new Date(s) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")} まで`;
}

export default function CouponsList() {
  const nav = useNavigate();
  const [rows] = useState(readCoupons);
  const [status, setStatus] = useState<Record<string, CouponStatusResult>>({});
  const [copied, setCopied] = useState("");

  // 受け取り済みかどうかと、どのゲームの景品かは、サーバーの記録で確かめる
  useEffect(() => {
    let alive = true;
    for (const c of rows)
      void getCouponStatus(c.token).then((s) => {
        if (alive) setStatus((m) => ({ ...m, [c.token]: s }));
      });
    return () => {
      alive = false;
    };
  }, [rows]);

  const copy = async (token: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(token);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      // コピーできなくても、コードは画面に出ている
    }
  };

  return (
    <div className="rdPage">
      <SiteHeader />
      <main className="rdMain clMain">
        <button type="button" className="rdBack" onClick={() => nav("/game")}>
          <span aria-hidden="true">‹</span> ゲームへ戻る
        </button>
        <header className="clHead">
          <h1>獲得クーポン</h1>
          {rows.length > 0 ? <span>{rows.length}枚</span> : null}
        </header>

        {rows.length === 0 ? (
          <div className="rdInfo clEmpty">
            <h2>まだクーポンがありません</h2>
            <p>ゲームで目標の点数を出すと、ここにクーポンが届きます。</p>
            <button type="button" className="rdGo" onClick={() => nav("/game")}>
              ゲームで遊ぶ
            </button>
          </div>
        ) : null}

        <ul className="clList">
          {rows.map((c) => {
            const s = status[c.token];
            const found = s?.ok && s.found ? s : null;
            const r = found?.reward;
            const kind = GAME_KINDS.find((k) => k === r?.difficulty);
            const code = (r?.coupon_code ?? c.coupon_code ?? "").trim();
            const isCode = (r?.display_mode ?? c.display_mode) === "code" && code !== "";
            const used = !!found && (found.used || !!found.used_confirmed_at);
            const limit = until(c.expires_at ?? r?.valid_to);
            const sub = [r?.store_name ?? c.store_name, r?.product_name ?? c.product_name].filter((v) => v?.trim()).join("・");
            const open = () => nav(`/game/coupon?token=${encodeURIComponent(c.token)}`);
            return (
              <li key={c.token} className={`rdTicket clTicket is-${kind ?? "old"}${used ? " is-used" : ""}`}>
                <div className={`rdPrize clPrize${s && !kind ? " no-art" : ""}`}>
                  {s && !kind ? null : <div className="rdTop clArt">{kind ? <GameArt kind={kind} /> : null}</div>}
                  <div className="clText">
                    {kind ? <span className="clGame">{REWARD_TARGET_LABEL[kind]}</span> : null}
                    <h2>{(r?.coupon_title ?? c.coupon_title)?.trim() || "クーポン"}</h2>
                    {sub ? <p>{sub}</p> : null}
                    {limit ? <p>{limit}</p> : null}
                  </div>
                </div>
                <div className="rdStub clStub">
                  {isCode ? (
                    <>
                      <code className="rdCode">{code}</code>
                      <button type="button" className="rdGo" onClick={() => void copy(c.token, code)}>
                        {copied === c.token ? "コピーしました" : "コードをコピー"}
                      </button>
                      <button type="button" className="clMore" onClick={open}>
                        くわしく見る
                      </button>
                    </>
                  ) : used ? (
                    <>
                      <p className="rdDone">受け取り済み</p>
                      <button type="button" className="clMore" onClick={open}>
                        くわしく見る
                      </button>
                    </>
                  ) : (
                    <button type="button" className="rdGo" onClick={open}>
                      QRコードを表示する
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
