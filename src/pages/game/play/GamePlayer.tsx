// src/pages/game/play/GamePlayer.tsx
// ゲーム中の全画面表示。ゲームの中身は engine/、ここは画面の部品・記録・景品を受け持つ。
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { formatSerial } from "../../../lib/surveys";
import * as audio from "../engine/audio.js";
import { DropGame } from "../engine/drop.js";
import { SwingGame } from "../engine/swing.js";
import type { ArcadeEngine, GameResult, Hud } from "../engine/types";
import { submitArcadeScore, type GameKind, type SubmitResult } from "../lib/arcadeApi";
import { readBest, saveBest } from "../lib/best";
import { getOrCreateDeviceId } from "../lib/guestName";
import { claimRewards, nextReward, type ClaimSummary, type RewardRow } from "../lib/rewards";
import "./GamePlayer.css";

type Phase = "play" | "pause" | "over";
type Over = GameResult & { best: number; isNew: boolean };

const fmt = (n: number) => Number(n).toLocaleString("ja-JP");

function recordText(r: SubmitResult): string {
  if (!r.ok) return "記録を登録できませんでした。";
  if (!r.recorded)
    return r.reason === "other_account"
      ? "この端末は別のアカウントの記録に使われているため、ランキングには登録されません。"
      : "この端末は記録を保存できない設定のため、ランキングには登録されません。";
  return r.updated
    ? `ランキングの記録を更新しました（${fmt(r.rank)}位）`
    : `自己ベスト ${fmt(r.best)}点のまま（${fmt(r.rank)}位）`;
}

export default function GamePlayer({
  kind,
  playerName,
  rewards,
  onClose,
  onRecorded,
}: {
  kind: GameKind;
  playerName: string;
  rewards: RewardRow[];
  onClose: () => void;
  onRecorded: () => void;
}) {
  const nav = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scoreRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const multRef = useRef<HTMLDivElement>(null);
  const skillRef = useRef<HTMLButtonElement>(null);
  const engineRef = useRef<ArcadeEngine | null>(null);
  const phaseRef = useRef<Phase>("play");
  const runRef = useRef(0);

  const [phase, setPhaseState] = useState<Phase>("play");
  const [over, setOver] = useState<Over | null>(null);
  const [record, setRecord] = useState<SubmitResult | null>(null);
  const [claim, setClaim] = useState<ClaimSummary | null>(null);
  const [muted, setMutedState] = useState(audio.muted);

  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  /** スコアを登録してから、景品を受け取る（ポイントの判定に登録済みの記録を使うため） */
  const send = useCallback(
    async (score: number) => {
      const run = runRef.current;
      setRecord(null);
      setClaim(null);
      const rec = await submitArcadeScore(kind, score, playerName);
      if (rec.ok && rec.recorded) onRecorded();
      if (run === runRef.current) setRecord(rec);
      const got = await claimRewards(rewards, kind, score, getOrCreateDeviceId(), playerName);
      if (run === runRef.current) setClaim(got);
    },
    [kind, playerName, rewards, onRecorded],
  );
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const pause = useCallback(() => {
    if (phaseRef.current !== "play") return;
    engineRef.current?.up(null);
    audio.bgm.duck(true);
    setPhase("pause");
  }, [setPhase]);

  const resume = useCallback(() => {
    if (phaseRef.current !== "pause") return;
    audio.unlock();
    audio.bgm.duck(false);
    setPhase("play");
  }, [setPhase]);

  const restart = () => {
    runRef.current++;
    audio.unlock();
    audio.se.tap();
    engineRef.current?.reset();
    audio.bgm.start(kind === "swing" ? "neon" : "sweets");
    setOver(null);
    setRecord(null);
    setClaim(null);
    setPhase("play");
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const root = rootRef.current!;
    const shown = { score: "", sub: "", mult: "", gauge: -1 };

    const hud = (d: Hud) => {
      const score = fmt(d.score);
      if (score !== shown.score) scoreRef.current!.textContent = shown.score = score;
      if (d.sub !== shown.sub) subRef.current!.textContent = shown.sub = d.sub;
      const mult = d.mult > 1 ? `×${d.mult}` : "";
      if (mult !== shown.mult) {
        const el = multRef.current!;
        el.textContent = shown.mult = mult;
        el.classList.remove("bump");
        void el.offsetWidth;
        el.classList.add("bump");
      }
      const btn = skillRef.current;
      if (btn && d.gauge != null && Math.floor(d.gauge) !== shown.gauge) {
        shown.gauge = Math.floor(d.gauge);
        btn.style.setProperty("--gauge", `${shown.gauge}%`);
        btn.disabled = shown.gauge < 100;
        btn.firstElementChild!.textContent = shown.gauge >= 100 ? "シャカシャカ！" : "ためて箱をふる";
      }
    };
    const onOver = (r: GameResult) => {
      const old = readBest(kind);
      const isNew = r.score > old;
      if (isNew) {
        saveBest(kind, r.score);
        if (old > 0) window.setTimeout(() => audio.se.best(), 350);
      }
      audio.bgm.stop();
      setOver({ ...r, best: Math.max(old, r.score), isNew });
      setPhase("over");
      void sendRef.current(r.score);
    };

    const Engine = kind === "swing" ? SwingGame : DropGame;
    const game = new Engine(canvas, { hud, over: onOver });
    engineRef.current = game;

    const resize = () => {
      const { width, height } = root.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      game.resize(width, height, dpr);
    };
    resize();
    audio.bgm.start(kind === "swing" ? "neon" : "sweets");
    audio.bgm.duck(false);

    let raf = 0;
    let last = 0;
    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(0.04, (ts - last) / 1000) : 0.016;
      last = ts;
      if (phaseRef.current === "play") game.update(dt);
      game.draw();
    };
    raf = requestAnimationFrame(frame);

    let pid: number | null = null;
    const down = (e: PointerEvent) => {
      if (phaseRef.current !== "play" || pid !== null) return;
      pid = e.pointerId;
      try {
        canvas.setPointerCapture(pid);
      } catch {
        // 取得できなくても遊べる
      }
      audio.unlock();
      game.down(e.clientX, e.clientY);
    };
    const move = (e: PointerEvent) => {
      if (phaseRef.current === "play") game.move(e.clientX, e.clientY, e.pointerType === "mouse");
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = null;
      if (phaseRef.current === "play") game.up(e.type === "pointerup" ? e.clientX : null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.code === "Space" && kind === "swing" && phaseRef.current === "play") {
        e.preventDefault();
        if (e.type === "keyup") game.up(null);
        else if (!e.repeat) game.down(0, 0);
      } else if (e.type === "keydown" && !e.repeat && (e.key === "Escape" || e.key === "p")) {
        if (phaseRef.current === "play") pause();
        else resume();
      }
    };
    const hidden = () => document.hidden && pause();
    const block = (e: Event) => e.preventDefault();

    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("touchmove", block, { passive: false });
    root.addEventListener("contextmenu", block);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", hidden);
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    return () => {
      runRef.current++;
      cancelAnimationFrame(raf);
      audio.bgm.stop();
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", hidden);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("touchmove", block);
      root.removeEventListener("contextmenu", block);
      document.documentElement.style.overflow = overflow;
      engineRef.current = null;
    };
  }, [kind, pause, resume, setPhase]);

  const toggleSound = () => {
    audio.unlock();
    audio.setMuted(!muted);
    setMutedState(!muted);
  };

  const next = over ? nextReward(rewards, kind, over.score) : null;
  const gotAny = !!claim && (claim.issued.length > 0 || claim.points.length > 0);

  return createPortal(
    <div className="gp" data-game={kind} ref={rootRef}>
      <canvas ref={canvasRef} className="gpCanvas" aria-label="ゲーム画面" />

      <div className="gpHud" hidden={phase === "over"}>
        <div className="gpMult" ref={multRef} />
        <div className="gpMid">
          <div className="gpScore" ref={scoreRef}>
            0
          </div>
          <div className="gpSub" ref={subRef} />
        </div>
        <button type="button" className="gpIcon" onClick={pause} aria-label="一時停止">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4.4" height="14" rx="1.5" />
            <rect x="13.6" y="5" width="4.4" height="14" rx="1.5" />
          </svg>
        </button>
      </div>
      {kind === "drop" ? (
        <button
          type="button"
          className="gpSkill"
          ref={skillRef}
          hidden={phase === "over"}
          onClick={() => engineRef.current?.skill?.()}
        >
          <span>ためて箱をふる</span>
        </button>
      ) : null}

      {phase === "pause" ? (
        <div className="gpDialog" role="dialog" aria-label="一時停止中">
          <div className="gpBox">
            <h2>一時停止中</h2>
            <button type="button" className="gpGo" onClick={resume}>
              つづける
            </button>
            <button type="button" className="gpQuiet" onClick={toggleSound}>
              音を{muted ? "出す" : "消す"}
            </button>
            <button type="button" className="gpQuiet" onClick={onClose}>
              やめる（記録は残りません）
            </button>
          </div>
        </div>
      ) : null}

      {phase === "over" && over ? (
        <div className="gpDialog" role="dialog" aria-label="結果">
          <div className="gpBox">
            <p className="gpReason">{over.reason}</p>
            <div className="gpResult">{fmt(over.score)}</div>
            <div className={over.isNew ? "gpBest is-new" : "gpBest"}>
              {over.isNew ? "★ 自己ベスト！" : `自己ベスト ${fmt(over.best)}`}
            </div>
            <div className="gpStats">
              {over.stats.map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v}</b>
                </div>
              ))}
            </div>

            <div className="gpRecord" role="status">
              {record ? recordText(record) : "ランキングに登録しています…"}
              {record && !record.ok ? (
                <button type="button" onClick={() => void send(over.score)}>
                  もう一度登録する
                </button>
              ) : null}
            </div>

            {claim?.issued.map((c) => (
              <div className="gpGot" key={c.token}>
                <small>クーポン獲得！</small>
                <b>{c.coupon_title || "クーポン"}</b>
                {c.display_mode === "code" && c.coupon_code ? (
                  <code>{c.coupon_code}</code>
                ) : (
                  <button type="button" onClick={() => nav(`/game/coupon?token=${encodeURIComponent(c.token)}`)}>
                    QRコードを表示する
                  </button>
                )}
              </div>
            ))}
            {claim?.points.map((p) => (
              <div className="gpGot" key={p.code}>
                <small>{p.points}ポイント獲得！</small>
                <code>{formatSerial(p.code)}</code>
                <button type="button" onClick={() => nav("/account/point-code", { state: { code: p.code } })}>
                  ポイントを受け取る
                </button>
              </div>
            ))}
            {claim && claim.needLogin > 0 ? (
              <div className="gpGot">
                <small>ポイントコードの条件を達成！</small>
                <span>ログインすると受け取れます。この記録は引き継がれます。</span>
                <button type="button" onClick={() => nav("/login")}>
                  ログインする
                </button>
              </div>
            ) : null}
            {claim && claim.failed > 0 ? (
              <div className="gpRecord">受け取れなかった報酬があります。通信を確認して、もう一度遊んでください。</div>
            ) : null}
            {claim && !gotAny && next ? (
              <div className="gpNext">
                「{next.coupon_title || "報酬"}」まで あと <b>{fmt(Number(next.score_threshold) - over.score)}点</b>
              </div>
            ) : null}

            <button type="button" className="gpGo" onClick={restart}>
              もう一回
            </button>
            <button type="button" className="gpQuiet" onClick={onClose}>
              ゲーム選択にもどる
            </button>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
