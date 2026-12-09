import React, { type ErrorInfo, type ReactNode } from "react";

interface Props { children: ReactNode }
interface State { failed: boolean }

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State { return { failed: true }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Application rendering failed", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return <main className="auth-shell" dir="rtl"><section className="auth-card"><h1>خطا در نمایش صفحه</h1><p>صفحه را دوباره بارگذاری کنید. اگر خطا ادامه داشت، تنظیمات سایت را بررسی کنید.</p><button type="button" onClick={() => window.location.reload()}>بارگذاری دوباره</button></section></main>;
    }
    return this.props.children;
  }
}
