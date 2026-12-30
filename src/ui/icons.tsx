/** The player's icons: 16 × 16, drawn in the current colour. */
const Icon = ({ children, className = "h-4 w-4" }: { children: React.ReactNode; className?: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    {children}
  </svg>
)

/** The free camera: an orbit round a point. */
export const OrbitIcon = () => (
  <Icon>
    <ellipse cx="8" cy="8" rx="6.5" ry="3" />
    <circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
  </Icon>
)

/** Straight down on the pitch. */
export const OverheadIcon = () => (
  <Icon>
    <rect x="2" y="3.5" width="12" height="9" rx="1" />
    <path d="M8 3.5v9" />
    <circle cx="8" cy="8" r="1.75" />
  </Icon>
)

export const PenIcon = () => (
  <Icon>
    <path d="M10.5 2.5l3 3-8 8H2.5v-3z" />
  </Icon>
)

export const ArrowIcon = () => (
  <Icon>
    <path d="M3 13L13 3M7 3h6v6" />
  </Icon>
)

export const CircleIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="5.5" />
  </Icon>
)

export const ClearIcon = () => (
  <Icon>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.75 9h5.5l.75-9" />
  </Icon>
)

/** The tactics board. */
export const BoardIcon = () => (
  <Icon>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <path d="M5 6l2 2M7 6L5 8M10 10.5a1.5 1.5 0 100-.01M6.5 11c1.5-2 3-3.5 4-5" />
  </Icon>
)

/** The studio: the stream's recording. */
export const StudioIcon = () => (
  <Icon>
    <rect x="1.5" y="4" width="9" height="8" rx="1.5" />
    <path d="M10.5 7l4-2v6l-4-2" />
  </Icon>
)

export const FullScreenIcon = () => (
  <Icon>
    <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
  </Icon>
)

/** A gamepad: playing on from a moment. */
export const PadIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <path d="M4.5 4.5h7a3 3 0 012.9 3.7l-.9 3.6a1.6 1.6 0 01-2.7.7L9 10.5H7l-1.8 2a1.6 1.6 0 01-2.7-.7l-.9-3.6a3 3 0 012.9-3.7z" />
    <path d="M5 7v2M4 8h2" />
    <circle cx="10.5" cy="7.5" r=".6" fill="currentColor" stroke="none" />
    <circle cx="11.75" cy="8.75" r=".6" fill="currentColor" stroke="none" />
  </Icon>
)

/** A replay: a play button in a frame. */
export const ReplayIcon = () => (
  <Icon>
    <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
    <path d="M6.5 6v4l3.5-2z" />
  </Icon>
)

/** Técnicas: keys on a keyboard. */
export const KeysIcon = () => (
  <Icon>
    <rect x="1.5" y="4" width="13" height="8" rx="1.5" />
    <path d="M4 6.75h.01M6.67 6.75h.01M9.33 6.75h.01M12 6.75h.01M5 9.5h6" />
  </Icon>
)

/** Settings: sliders. */
export const SlidersIcon = () => (
  <Icon>
    <path d="M2.5 4.5h11M2.5 11.5h11" />
    <circle cx="6" cy="4.5" r="1.5" fill="#0b1430" />
    <circle cx="10.5" cy="11.5" r="1.5" fill="#0b1430" />
  </Icon>
)

/** The tactical view: the pitch from above with a trail curving across it. */
/** The Director: a film camera. */
export const DirectorIcon = () => (
  <Icon>
    <rect x="1.5" y="5.5" width="9" height="7" rx="1" />
    <path d="M10.5 8l4-2v6l-4-2" />
    <circle cx="4" cy="3.5" r="1.5" />
    <circle cx="8" cy="3.5" r="1.5" />
  </Icon>
)

export const TacticIcon = () => (
  <Icon>
    <rect x="1.5" y="3.5" width="13" height="9" rx="1" />
    <path d="M3.5 10.5c2-4 4 1 6-2.5s2-2 3-2.5" />
    <circle cx="12.5" cy="5.5" r="1" fill="currentColor" stroke="none" />
  </Icon>
)

/** The list of games: stacked cards. */
export const GamesIcon = () => (
  <Icon>
    <rect x="2.5" y="5.5" width="11" height="8" rx="1.25" />
    <path d="M4 3.5h8M5.5 1.75h5" />
  </Icon>
)

/** Som do jogo: alto-falante com ondas. */
export const SoundIcon = () => (
  <Icon>
    <path d="M2.5 6h2.2L8 3.5v9L4.7 10H2.5z" />
    <path d="M10.5 5.5a3.5 3.5 0 010 5M12.5 3.5a6.2 6.2 0 010 9" />
  </Icon>
)

/** Som desligado. */
export const MuteIcon = () => (
  <Icon>
    <path d="M2.5 6h2.2L8 3.5v9L4.7 10H2.5z" />
    <path d="M10.5 6l4 4M14.5 6l-4 4" />
  </Icon>
)
