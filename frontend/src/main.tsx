import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
// Satu berkas Inter variable (bukan 4 bobot statis) agar lebih sedikit
// permintaan font dan tidak menunda visual completeness. Font mono memakai
// stack sistem (tanpa unduhan tambahan).
import "@fontsource-variable/inter";
import "./style.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
