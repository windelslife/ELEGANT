import { evfcLogoPaths } from './evfc-logo-art';

const logoLayers = [
  { name: 'panel', fill: '#0a0b0d', paths: evfcLogoPaths.panel },
  { name: 'figure', fill: '#141517', paths: evfcLogoPaths.figure },
  { name: 'coral', fill: '#de592c', paths: evfcLogoPaths.coral },
  { name: 'orange', fill: '#ef9a49', paths: evfcLogoPaths.orange },
] as const;

/**
 * Code-based vector recreation of the EVFC logo. All visible artwork
 * is SVG path geometry; the original raster is not shipped or rendered.
 */
export default function EvfcLogo() {
  return (
    <svg
      className="evfc-logo-art"
      width="666"
      height="234"
      viewBox="0 0 666 234"
      role="presentation"
      focusable="false"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      {logoLayers.map((layer) => (
        <g key={layer.name} fill={layer.fill}>
          {layer.paths.map((path, index) => <path key={index} d={path} />)}
        </g>
      ))}
    </svg>
  );
}
