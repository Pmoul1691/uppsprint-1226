import { LOGO_URL } from '@/utils/constants';

export const UltradiaLogo = () => (
  <img 
    src={LOGO_URL}
    alt="UpSprint.io Logo"
    className="w-10 h-10 mr-3"
    data-testid="ultradia-logo"
  />
);

export const TimerRing = ({ progress, size = 180, color = "rgb(var(--app-action-rgb))" }) => {
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (progress / 100) * circumference;

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--border-light)" strokeWidth={strokeWidth} />
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={strokeWidth}
        strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" className="transition-all duration-1000" />
    </svg>
  );
};

export default TimerRing;
