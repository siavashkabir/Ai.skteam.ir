export type Language = "fa" | "en" | "tr";

export const labels: Record<Language, Record<string, string>> = {
  fa: {
    chat: "گفت‌وگو", admin: "پنل مدیریت", settings: "تنظیمات",
    adminPanel: "پنل مدیریت", workArea: "فضای کار", ownerPreview: "نمای مالک",
    activeWorkspace: "فضای کار فعال", privateEnvironment: "محیط خصوصی",
    language: "زبان", signOut: "خروج", help: "راهنما",
    ownerAccount: "حساب مالک", closeMenu: "بستن منو",
    loadingChat: "در حال بارگذاری…", newChat: "گفت‌وگوی جدید",
    studio: "استودیو", projects: "پروژه‌ها", files: "فایل‌ها",
    inbox: "صندوق پیام", usage: "اعتبار و مصرف",
  },
  en: {},
  tr: {},
};

const enOverrides: Record<string, string> = {
  chat: "Chat", admin: "Admin", settings: "Settings", adminPanel: "Admin panel",
  workArea: "Work area", ownerPreview: "Owner preview", activeWorkspace: "Active workspace",
  privateEnvironment: "Private environment", language: "Language", signOut: "Sign out",
  help: "Help", ownerAccount: "Owner account", closeMenu: "Close menu",
  loadingChat: "Loading…", newChat: "New chat", studio: "Studio",
  projects: "Projects", files: "Files", inbox: "Inbox", usage: "Credits & usage",
};
const trOverrides: Record<string, string> = {
  chat: "Sohbet", admin: "Yönetim", settings: "Ayarlar", adminPanel: "Yönetim paneli",
  workArea: "Çalışma alanı", ownerPreview: "Sahip önizlemesi", activeWorkspace: "Aktif çalışma alanı",
  privateEnvironment: "Özel ortam", language: "Dil", signOut: "Çıkış",
  help: "Yardım", ownerAccount: "Sahip hesabı", closeMenu: "Menüyü kapat",
  loadingChat: "Yükleniyor…", newChat: "Yeni sohbet", studio: "Stüdyo",
  projects: "Projeler", files: "Dosyalar", inbox: "Gelen kutusu", usage: "Kredi ve kullanım",
};
Object.assign(labels.en, enOverrides);
Object.assign(labels.tr, trOverrides);

export function tr(key: string, language: Language): string {
  return labels[language][key] ?? labels.fa[key] ?? key;
}
export const languageLabels: Record<Language, string> = { fa: "فارسی", en: "English", tr: "Türkçe" };
