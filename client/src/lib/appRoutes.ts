/** Every URL that renders the panel. A member who signs in on /login must not land on 404. */
export const APP_PATHS = [
  "/login",
  "/signup",
  "/chat",
  "/studio",
  "/coding",
  "/media",
  "/instagram",
  "/trade",
  "/files",
  "/credits",
  "/admin",
  "/invite",
  "/settings",
  "/help",
  "/events",
] as const;

/** Direct links that map to a panel view when the app opens. */
export const PATH_VIEW_ALIAS: Record<string, string> = {
  credits: "usage",
  login: "chat",
  signup: "chat",
};
