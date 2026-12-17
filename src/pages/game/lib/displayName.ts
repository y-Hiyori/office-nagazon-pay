import { supabase } from "../../../lib/supabase";

/** ログイン中の人の表示名。ログインしていなければ null */
export async function getMemberName(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) return null;
  const { data: p } = await supabase.from("profiles_view").select("name").eq("id", userId).maybeSingle();
  const name = typeof p?.name === "string" ? p.name.trim().slice(0, 20) : "";
  return name || "User";
}
