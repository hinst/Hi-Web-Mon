import { createRoot } from "react-dom/client";
import "../css/index.css";
import App from "./app.tsx";

const appElement = document.getElementById("app");
if (!appElement) throw new Error("Cannot find element app");

const root = createRoot(appElement);
root.render(<App />);
