import { createRoot } from "react-dom/client";
import { App } from "./App";
import {
  bootPersistence,
  type BootResult,
} from "./app/persistence";
import { createEmptyDocument } from "./domain/commands";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";

const rootElement = document.getElementById("root")!;

const render = (boot: BootResult) => {
  createRoot(rootElement).render(<App boot={boot} />);
};

bootPersistence().then(
  (boot) => render(boot),
  () =>
    render({
      initialDoc: createEmptyDocument(),
      store: null,
      persistenceEnabled: false,
      failure:
        "Local data unavailable. Check recovery or export before editing.",
    }),
);
