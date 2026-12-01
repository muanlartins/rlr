import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import { PlayPage } from "./play/play"
import { TechniquesPage } from "./techniques/page"
import "./index.css"

const query = new URLSearchParams(location.search)
const home = () => (location.search = "")

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {query.has("play") ? <PlayPage onClose={home} /> : query.has("tecnicas") ? <TechniquesPage onClose={home} /> : <App />}
  </StrictMode>,
)
