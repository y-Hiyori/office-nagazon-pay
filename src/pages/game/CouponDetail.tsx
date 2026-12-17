// src/pages/game/CouponDetail.tsx
// 獲得したクーポン1枚。お店で見せるQRコード、または割引コードを大きく出す。
import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { useNavigate, useSearchParams } from "react-router-dom";
import Loading from "../../components/Loading";
import SiteFooter from "../../components/SiteFooter";
import SiteHeader from "../../components/SiteHeader";
import { GAME_KINDS, REWARD_TARGET_LABEL } from "./lib/arcadeApi";
import { getCouponStatus, type CouponStatusResult } from "./lib/couponApi";
import { readCoupons } from "./lib/rewards";
import GameArt from "./ui/GameArt";
import "./RewardDetail.css";
import "./CouponDetail.css";

const CHECK_MS = 3000;

function day(s?: string | null) {
  const d = s ? new Date(s) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function CouponDetail() {
  const [sp] = useSearchParams();
  const token = (sp.get("token") ?? "").trim() || readCoupons()[0]?.token || "";
  // 別のクーポンに移ったら、前の状態を残さず最初から読む
  return <CouponTicket key={token} token={token} />;
}

function CouponTicket({ token }: { token: string }) {
  const nav = useNavigate();
  const [saved] = useState(() => readCoupons().find((c) => c.token === token));
  const [status, setStatus] = useState<CouponStatusResult | null>(null);
  const [tries, setTries] = useState(0);
  const [copied, setCopied] = useState(false);

  // お店で受け取りが確定したら画面を切り替える。確定したあとや、画面を見ていない間は確認しない。
  useEffect(() => {
    if (!token) return;
    let alive = true;
    let timer = 0;
    const check = async () => {
      if (!document.hidden) {
        const s = await getCouponStatus(token);
        if (!alive) return;
        // 一度読めたあとの通信エラーでは、表示中のQRコードを消さない
        setStatus((old) => (s.ok || !old?.ok ? s : old));
        if (s.ok && (!s.found || s.used || s.used_confirmed_at || s.reward?.display_mode === "code")) return;
      }
      timer = window.setTimeout(() => void check(), CHECK_MS);
    };
    void check();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [token, tries]);

  const found = status?.ok && status.found ? status : null;
  const missing = !token || (status?.ok === true && !status.found);
  const r = found?.reward;
  const kind = GAME_KINDS.find((k) => k === r?.difficulty);
  const used = !!found && (found.used || !!found.used_confirmed_at);
  const code = (r?.coupon_code ?? saved?.coupon_code ?? "").trim();
  const isCode = (r?.display_mode ?? saved?.display_mode) === "code" && code !== "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // コピーできなくても、コードは画面に出ている
    }
  };

  const rows: [string, string | null | undefined][] = [
    ["商品", r?.product_name ?? saved?.product_name],
    ["内容", r?.description ?? saved?.description],
    ["受け取った日時", day(found?.used_confirmed_at)],
    ["使い始め", day(r?.valid_from)],
    ["有効期限", day(saved?.expires_at ?? r?.valid_to)],
    ["お店の案内", r?.store_info],
    ["使う人", found?.user_name],
  ];
  const shown = rows.filter(([, v]) => v?.trim());
  const store = (r?.store_name ?? saved?.store_name ?? "").trim();

  return (
    <div className="rdPage">
      <SiteHeader />
      <main className="rdMain">
        <button type="button" className="rdBack" onClick={() => nav("/game/coupons")}>
          <span aria-hidden="true">‹</span> 獲得クーポンへ戻る
        </button>

        {missing ? (
          <div className="rdInfo">
            <p>このクーポンは見つかりませんでした。</p>
          </div>
        ) : !status ? (
          <Loading />
        ) : !found ? (
          <div className="rdInfo">
            <p>クーポンを読み込めませんでした。</p>
            <button
              type="button"
              className="rdGo"
              onClick={() => {
                setStatus(null);
                setTries((n) => n + 1);
              }}
            >
              もう一度読み込む
            </button>
          </div>
        ) : (
          <>
            <article className={`rdTicket cdTicket is-${kind ?? "old"}`}>
              <div className="rdTop">
                {kind ? <GameArt kind={kind} /> : null}
                <span className="rdGame">{kind ? REWARD_TARGET_LABEL[kind] : "クーポン"}</span>
              </div>
              <div className="rdPrize">
                <h1>{(r?.coupon_title ?? saved?.coupon_title)?.trim() || "クーポン"}</h1>
                {store ? <p>{store}</p> : null}
              </div>
              <div className="rdStub">
                {isCode ? (
                  <>
                    <code className="rdCode">{code}</code>
                    <button type="button" className="rdGo" onClick={() => void copy()}>
                      {copied ? "コピーしました" : "コードをコピー"}
                    </button>
                    <p className="rdNote">お会計のクーポン欄に入力すると割引になります。</p>
                  </>
                ) : used ? (
                  <>
                    <p className="rdDone">受け取り済み</p>
                    <p className="rdNote">このクーポンは使い終わりました。</p>
                  </>
                ) : (
                  <>
                    <div className="cdQr" role="img" aria-label="お店で見せるQRコード">
                      <QRCode
                        value={`${window.location.origin}/game/coupon-redeem?token=${encodeURIComponent(token)}`}
                        size={232}
                      />
                    </div>
                    <p className="rdNote">
                      お店のスタッフに、この画面を見せてください。読み取って確認が終わると「受け取り済み」に変わります。
                    </p>
                  </>
                )}
              </div>
            </article>

            {shown.length > 0 ? (
              <section className="rdInfo cdInfo" aria-label="クーポンの情報">
                <dl>
                  {shown.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
