import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

type ArtworkProps = { size?: number };

const outline = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

// Tabler Icons v3.34.1 (MIT). Source paths and notice are listed in assets/licenses-note.md.
const fileOutline = 'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z';
const fileFold = 'M14 3v4a1 1 0 0 0 1 1h4';

export function EmptyLibraryArt({ size = 156 }: ArtworkProps) {
  const { colors } = useTheme();

  return (
    <Svg width={size} height={size * (108 / 156)} viewBox="0 0 156 108" accessible={false}>
      <Rect x={18} y={14} width={116} height={80} rx={26} fill={colors.blueSoft} />
      <Path d="M20 96h12m8 0h76m8 0h12" stroke={colors.blueBorder} strokeWidth={1.5} {...outline} />
      <Circle cx={26} cy={40} r={2.5} fill={colors.blueBorder} />
      <Path d="M121 24v10m-5 -5h10" stroke={colors.blueBorder} strokeWidth={1.5} {...outline} />
      <G transform="translate(47 9) scale(2.5)" stroke={colors.blueAccent} strokeWidth={0.65} {...outline}>
        <Path d={fileOutline} fill={colors.surface} />
        <Path d={fileFold} fill={colors.blueSoft} />
      </G>
      <Path
        d="M41 68V49a6 6 0 0 1 6 -6h14l7 7h23a6 6 0 0 1 6 6v12z"
        fill={colors.surface}
      />
      <G transform="translate(26 30) scale(3.75)">
        <Path
          d="M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2"
          fill={colors.blueSurface}
          stroke={colors.blueAccent}
          strokeWidth={0.48}
          {...outline}
        />
      </G>
      <Path d="M50 82h24" stroke={colors.blueBorder} strokeWidth={1.5} {...outline} />
      <Circle cx={110} cy={76} r={19} fill={colors.surface} stroke={colors.blueAccent} strokeWidth={1.7} />
      <G transform="translate(96 62) scale(1.17)" fill="none" stroke={colors.blueAccent} strokeWidth={1.65} {...outline}>
        <Path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" />
        <Path d="M21 21l-6 -6" />
      </G>
    </Svg>
  );
}

export function WorkbenchHeroArt({ size = 120 }: ArtworkProps) {
  const { colors } = useTheme();

  return (
    <Svg width={size} height={size * 0.8} viewBox="0 0 120 96" accessible={false}>
      <Rect x={16} y={6} width={88} height={84} rx={22} fill={colors.blueSoft} />
      <Path
        d="M22 30h76m-76 18h76m-76 18h76M42 12v72m18 -72v72m18 -72v72"
        fill="none"
        stroke={colors.blueBorder}
        strokeWidth={0.75}
        opacity={0.6}
      />
      <Rect x={46} y={26} width={38} height={46} rx={5} fill={colors.blueSurface} />
      <G transform="translate(30 16) scale(2.5)" stroke={colors.blueAccent} strokeWidth={0.65} {...outline}>
        <Path d={fileOutline} fill={colors.surface} />
        <Path d={fileFold} fill={colors.blueSoft} />
        <Path d="M9 17h6M9 13h6" />
      </G>
      <G transform="translate(18 6) scale(3.5)" fill="none" stroke={colors.blueAccent} strokeWidth={0.6} {...outline}>
        <Path d="M4 7v-1a2 2 0 0 1 2 -2h2M4 17v1a2 2 0 0 0 2 2h2M16 4h2a2 2 0 0 1 2 2v1M16 20h2a2 2 0 0 0 2 -2v-1" />
        <Path d="M5 12l14 0" />
      </G>
      <Circle cx={99} cy={27} r={2.5} fill={colors.blueAccent} />
      <Circle cx={24} cy={69} r={2} fill={colors.blueBorder} />
    </Svg>
  );
}

const subjectArt = {
  calculus: {
    ink: 'blueAccent', tint: 'blueSoft',
    paths: ['M7 19a2 2 0 0 0 2 2c2 0 2 -4 3 -9s1 -9 3 -9a2 2 0 0 1 2 2'],
  },
  physics: {
    ink: 'violet', tint: 'violetSoft',
    paths: [
      'M12 12v.01',
      'M19.071 4.929c-1.562 -1.562 -6 .337 -9.9 4.243c-3.905 3.905 -5.804 8.337 -4.242 9.9c1.562 1.561 6 -.338 9.9 -4.244c3.905 -3.905 5.804 -8.337 4.242 -9.9',
      'M4.929 4.929c-1.562 1.562 .337 6 4.243 9.9c3.905 3.905 8.337 5.804 9.9 4.242c1.561 -1.562 -.338 -6 -4.244 -9.9c-3.905 -3.905 -8.337 -5.804 -9.9 -4.242',
    ],
  },
  os: {
    ink: 'green', tint: 'greenSoft',
    paths: [
      'M8 9l3 3l-3 3M13 15l3 0',
      'M3 4m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z',
    ],
  },
  mechanics: {
    ink: 'blueText', tint: 'blueSurface',
    paths: [
      'M12 13m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
      'M14.167 10.5c.722 -1.538 1.156 -3.043 1.303 -4.514c.22 -1.63 -.762 -2.986 -3.47 -2.986s-3.69 1.357 -3.47 2.986c.147 1.471 .581 2.976 1.303 4.514',
      'M13.169 16.751c.97 1.395 2.057 2.523 3.257 3.386c1.3 1 2.967 .833 4.321 -1.512c1.354 -2.345 .67 -3.874 -.85 -4.498c-1.348 -.608 -2.868 -.985 -4.562 -1.128',
      'M8.664 13c-1.693 .143 -3.213 .52 -4.56 1.128c-1.522 .623 -2.206 2.153 -.852 4.498s3.02 2.517 4.321 1.512c1.2 -.863 2.287 -1.991 3.258 -3.386',
    ],
  },
  english: {
    ink: 'violet', tint: 'violetSoft',
    paths: [
      'M9 6.371c0 4.418 -2.239 6.629 -5 6.629M4 6.371h7M5 9c0 2.144 2.252 3.908 6 4',
      'M12 20l4 -9l4 9M19.1 18h-6.2M6.694 3l.793 .582',
    ],
  },
  general: {
    ink: 'textSecondary', tint: 'surfaceSubtle',
    paths: ['M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12z', 'M19 16h-12a2 2 0 0 0 -2 2M9 8h6'],
  },
} as const;

export function SubjectEmblem({ subject = 'general', size = 40 }: ArtworkProps & { subject?: keyof typeof subjectArt }) {
  const { colors } = useTheme();
  const { ink, tint, paths } = subjectArt[subject];
  const accent = colors[ink];

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      <Rect x={2} y={2} width={44} height={44} rx={14} fill={colors[tint]} />
      <Rect x={6} y={6} width={36} height={36} rx={11} fill={colors.surface} stroke={accent} strokeOpacity={0.22} />
      <G transform="translate(12 12)" fill="none" stroke={accent} strokeWidth={1.75} {...outline}>
        {paths.map((path) => <Path key={path} d={path} />)}
      </G>
    </Svg>
  );
}

export function SparkFlameArt({ size = 64 }: ArtworkProps) {
  const { colors } = useTheme();

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <Circle cx={32} cy={32} r={27} fill={colors.orangeSoft} />
      <Circle cx={32} cy={32} r={23} fill="none" stroke={colors.orangeBorder} />
      <G transform="translate(10.4 10) scale(1.8)" stroke={colors.orange} strokeWidth={0.9} {...outline}>
        <Path
          d="M12 10.941c2.333 -3.308 .167 -7.823 -1 -8.941c0 3.395 -2.235 5.299 -3.667 6.706c-1.43 1.408 -2.333 3.621 -2.333 5.588c0 3.704 3.134 6.706 7 6.706s7 -3.002 7 -6.706c0 -1.712 -1.232 -4.403 -2.333 -5.588c-2.084 3.353 -3.257 3.353 -4.667 2.235"
          fill={colors.orangeBorder}
        />
        <Path d="M12 20c-2 0 -3.5 -1.4 -3.5 -3.1c0 -1.2 .7 -2.4 2.2 -3.7c.3 1.2 1 1.7 1.6 1.9c.7 -.5 1.2 -1.2 1.5 -2c1.2 1.4 1.7 2.6 1.7 3.8c0 1.7 -1.5 3.1 -3.5 3.1z" fill={colors.orangeSoft} />
      </G>
      <Path d="M46 13v8m-4 -4h8" stroke={colors.orange} strokeWidth={1.4} {...outline} />
      <Circle cx={16} cy={22} r={1.5} fill={colors.orange} />
    </Svg>
  );
}
