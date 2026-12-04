// api/survey-submit.js
// 商品リクエストアンケートの回答を受け取る。
// 1) Supabase の survey_responses テーブルへ保存（service role）
// 2) テーブルが無い等で保存できなかった場合は、お問い合わせメールの仕組みで管理者へ通知（フォールバック）
import { createClient } from "@supabase/supabase-js";

const trimStr = (v) => String(v ?? "").trim();

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, status: "METHOD_NOT_ALLOWED" });

  try {
    const { grade, usage, q1, q2, q3, hp } = req.body || {};

    // honeypot（ボット対策）: 何か入ってたら“成功扱いで捨てる”
    if (hp && String(hp).trim() !== "") {
      return res.json({ ok: true, status: "SPAM_IGNORED" });
    }

    const a1 = trimStr(q1);
    const a2 = trimStr(q2);
    const a3 = trimStr(q3);
    const gradeVal = trimStr(grade).slice(0, 20);
    const usageVal = trimStr(usage).slice(0, 50);

    if (!gradeVal || !usageVal || !a1 || !a2 || !a3) {
      return res.status(400).json({ ok: false, status: "MISSING" });
    }

    // 長すぎる入力は切り詰め（DB/メール保護）
    const c1 = a1.slice(0, 4000);
    const c2 = a2.slice(0, 4000);
    const c3 = a3.slice(0, 4000);

    let stored = false;

    // ---- 1) Supabase へ保存 ----
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
        const { error } = await sb.from("survey_responses").insert({
          grade: gradeVal,
          usage_frequency: usageVal,
          q1_want: c1,
          q2_price: c2,
          q3_drinks_meals: c3,
          user_agent: String(req.headers["user-agent"] || "").slice(0, 500),
        });
        if (!error) {
          stored = true;
        } else {
          console.error("SURVEY_DB_INSERT_FAILED:", error?.message || error);
        }
      } catch (e) {
        console.error("SURVEY_DB_ERROR:", e?.message || e);
      }
    }

    // ---- 2) フォールバック: お問い合わせメールで通知 ----
    if (!stored) {
      const need = [
        "EMAILJS_SERVICE_ID",
        "EMAILJS_PUBLIC_KEY",
        "EMAILJS_PRIVATE_KEY",
        "EMAILJS_CONTACT_TEMPLATE_ID",
      ];
      const missing = need.filter((k) => !process.env[k]);
      if (missing.length) {
        return res.status(500).json({ ok: false, status: "NO_BACKEND", missing });
      }

      const message =
        "【商品リクエストアンケート】\n\n" +
        `■ 学年: ${gradeVal}\n` +
        `■ 利用頻度: ${usageVal}\n\n` +
        "■ 1. お菓子で欲しい商品\n" +
        `${c1}\n\n` +
        "■ 2. 1個いくらなら買うか\n" +
        `${c2}\n\n` +
        "■ 3. お菓子以外で置いてほしいもの（飲料・インスタントご飯系）\n" +
        `${c3}`;

      const payload = {
        service_id: process.env.EMAILJS_SERVICE_ID,
        template_id: process.env.EMAILJS_CONTACT_TEMPLATE_ID,
        user_id: process.env.EMAILJS_PUBLIC_KEY,
        accessToken: process.env.EMAILJS_PRIVATE_KEY,
        template_params: {
          contact_name: "アンケート回答",
          contact_email: "survey@nagazon.local",
          contact_subject: "商品リクエストアンケート",
          contact_message: message,
          contact_order_id: "（アンケート）",
        },
      };

      const r = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await r.text();
      if (!r.ok) {
        return res.status(500).json({ ok: false, status: "EMAILJS_FAILED", detail: text });
      }
    }

    return res.json({ ok: true, status: stored ? "STORED" : "MAILED" });
  } catch (e) {
    console.error("SURVEY_SUBMIT_ERROR:", e);
    return res.status(500).json({ ok: false, status: "SERVER_ERROR", message: String(e?.message || e) });
  }
}
