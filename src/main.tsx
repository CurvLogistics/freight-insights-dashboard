import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import App from "./App.tsx";
import { AuthGate } from "./auth/AuthGate";
import "./index.css";
import { rememberStartView } from "./lib/startView";

// Keep ?view=insights (Monday email link) through the sign-in screen
rememberStartView();

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
if (!PUBLISHABLE_KEY) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY");
}

createRoot(document.getElementById("root")!).render(
  <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/">
    <AuthGate>
      <App />
    </AuthGate>
  </ClerkProvider>,
);
