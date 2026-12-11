import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "./styles/index.css";
import App from "./App";
import QuickLauncher from "./pages/QuickLauncher";

// Alt+Space 浮窗与主窗口共用同一份前端资源，通过查询参数分流，避免改动主界面结构
const isQuickWindow = new URLSearchParams(window.location.search).get("window") === "quick";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isQuickWindow ? <QuickLauncher /> : <App />}</React.StrictMode>,
);
