import { StrictMode, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import { PlayPage } from "./play/play"
import { RotationPage } from "./rotation/page"
import { ShotsPage } from "./shots/page"
import { TechniquesPage } from "./techniques/page"
import "./index.css"

/**
 * The pages, by the address's query (`?play`, `?tecnicas`, `?girar`, `?chute`, nothing for the home and the replays), moved between
 * without reloading, so a file dropped on one page can open on another.
 */
function Root() {
  const [search, setSearch] = useState(location.search)
  /** Files handed to the page being opened. */
  const [handed, setHanded] = useState<File[]>()
  useEffect(() => {
    const onPop = () => (setHanded(undefined), setSearch(location.search))
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const go = (to: string, files?: File[]) => {
    history.pushState(null, "", `${location.pathname}${to}`)
    setHanded(files)
    setSearch(location.search)
  }
  const home = () => go("")
  const query = new URLSearchParams(search)
  if (query.has("play")) return <PlayPage onClose={home} />
  if (query.has("girar")) return <RotationPage onClose={home} />
  if (query.has("chute")) return <ShotsPage onClose={home} />
  if (query.has("tecnicas")) return <TechniquesPage key={handed ? "handed" : "page"} files={handed} onClose={home} />
  return <App onTechniques={(files) => go("?tecnicas", files)} onRotation={() => go("?girar")} onShots={() => go("?chute")} />
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
