// src/lib/authErrors.ts
// Supabase 認証のエラー（英語）を、利用者が次に何をすればいいか分かる日本語にする

export const isEmailLike = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export const PASSWORD_MIN = 6;

export function authErrorMessage(raw: string | null | undefined): string {
  const msg = String(raw ?? "");
  const m = msg.toLowerCase();

  if (m.includes("invalid login credentials")) {
    return "メールアドレスかパスワードが違います。入力内容を確かめて、もう一度お試しください。";
  }
  if (m.includes("email not confirmed")) {
    return "メールアドレスの確認がまだ終わっていません。登録時に届いた確認メールのリンクを開いてください。";
  }
  if (m.includes("already registered") || m.includes("already been registered") || m.includes("user already exists")) {
    return "このメールアドレスはすでに登録されています。ログイン画面からログインしてください。";
  }
  if (m.includes("same") && m.includes("password")) {
    return "今と同じパスワードは使えません。別のパスワードを入力してください。";
  }
  if (m.includes("password should be at least") || m.includes("weak password") || m.includes("password is too weak")) {
    return `パスワードは${PASSWORD_MIN}文字以上で、推測されにくいものにしてください。`;
  }
  if (m.includes("auth session missing") || m.includes("session not found") || m.includes("jwt expired")) {
    return "再設定リンクの有効期限が切れたか、リンクが正しくありません。もう一度、再設定メールを送ってください。";
  }
  if (m.includes("invalid format") || m.includes("invalid email") || m.includes("unable to validate email")) {
    return "メールアドレスの形式が正しくありません（例: taro@example.com）。";
  }
  if (m.includes("rate limit") || m.includes("for security purposes") || m.includes("too many")) {
    return "短い時間に何度も操作されました。1分ほど待ってから、もう一度お試しください。";
  }
  if (m.includes("failed to fetch") || m.includes("network")) {
    return "通信できませんでした。電波の良い場所で、もう一度お試しください。";
  }
  if (m.includes("signups not allowed") || m.includes("signup is disabled")) {
    return "現在、新しいアカウントの登録を受け付けていません。";
  }
  return msg
    ? `うまくいきませんでした（${msg}）。時間をおいて、もう一度お試しください。`
    : "うまくいきませんでした。時間をおいて、もう一度お試しください。";
}
