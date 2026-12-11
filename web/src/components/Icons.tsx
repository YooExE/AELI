interface Props {
  size?: number;
}

const base = (size = 18) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});

export const IconWave = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M4 12h1.5M8 8v8M12 5v14M16 9v6M20 12h-1.5" />
  </svg>
);

export const IconChat = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M20 12a7 7 0 0 1-7 7H8l-4 3v-4.5A7 7 0 0 1 4 12a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7Z" />
  </svg>
);

export const IconMemory = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M12 4a4 4 0 0 1 4 4v1a3 3 0 0 1 0 6v1a4 4 0 0 1-8 0v-1a3 3 0 0 1 0-6V8a4 4 0 0 1 4-4Z" />
    <path d="M12 4v16M9 8h6M9 16h6" />
  </svg>
);

export const IconChip = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="7" y="7" width="10" height="10" rx="2" />
    <path d="M10 3v2M14 3v2M10 19v2M14 19v2M3 10h2M3 14h2M19 10h2M19 14h2" />
  </svg>
);

export const IconLayers = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Z" />
    <path d="m4 12 8 4.5 8-4.5M4 16.5 12 21l8-4.5" />
  </svg>
);

export const IconGrid = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
  </svg>
);

export const IconShield = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M12 3 5 6v6c0 4.2 3 7.4 7 9 4-1.6 7-4.8 7-9V6l-7-3Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

export const IconLock = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
  </svg>
);

export const IconMoon = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
  </svg>
);

export const IconGear = ({ size }: Props) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.6a2 2 0 1 1 4 0A1.7 1.7 0 0 0 16.9 6l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 12a2 2 0 1 1 0 4Z" />
  </svg>
);

export const IconMic = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
  </svg>
);

export const IconMicOff = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M3 3l18 18" />
    <path d="M9 5a3 3 0 0 1 6 0v6M15 15a3 3 0 0 1-5-2" />
    <path d="M5 11a7 7 0 0 0 10.5 6.1M19 11v1M12 18v3M9 21h6" />
  </svg>
);

export const IconSend = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M4 12 20 4l-7 16-2.5-6.5L4 12Z" />
  </svg>
);

export const IconStop = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);

export const IconClose = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const IconPlus = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconTrash = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </svg>
);

export const IconPlay = ({ size }: Props) => (
  <svg {...base(size)}>
    <path d="M7 4l12 8-12 8V4Z" />
  </svg>
);

export const IconLaptop = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="4" y="5" width="16" height="11" rx="2" />
    <path d="M2 19h20" />
  </svg>
);

export const IconPhone = ({ size }: Props) => (
  <svg {...base(size)}>
    <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
    <path d="M11 18.5h2" />
  </svg>
);
