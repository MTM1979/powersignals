import { Navigate, Route, Routes } from "react-router-dom";
import { BOTS } from "./data/bots";
import { MARKETS } from "./data/markets";
import { Layout } from "./components/Layout";
import { SignalPage } from "./pages/SignalPage";
import { BotPage } from "./pages/BotPage";
import { ExtensionsPage } from "./pages/ExtensionsPage";

export function AppRoutes() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to="/signals/forex" replace />} />
        <Route
          path="/signals/forex"
          element={<SignalPage market={MARKETS.forex} />}
        />
        <Route
          path="/signals/crypto"
          element={<SignalPage market={MARKETS.crypto} />}
        />
        <Route
          path="/signals/indices-global"
          element={<SignalPage market={MARKETS["indices-global"]} />}
        />
        <Route
          path="/signals/indices-us"
          element={<SignalPage market={MARKETS["indices-us"]} />}
        />
        <Route
          path="/signals/gold-silver"
          element={<SignalPage market={MARKETS["gold-silver"]} />}
        />
        <Route path="/extensions" element={<ExtensionsPage />} />
        <Route
          path="/trading-bots/gold-silver"
          element={<BotPage bot={BOTS["gold-silver"]} />}
        />
        <Route
          path="/trading-bots/forex"
          element={<BotPage bot={BOTS.forex} />}
        />
        <Route path="*" element={<Navigate to="/signals/forex" replace />} />
      </Routes>
    </Layout>
  );
}
