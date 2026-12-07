import { useState } from 'react';
import {
  Smartphone,
  CreditCard,
  Briefcase,
  BookOpen,
  KeyRound,
  Shirt,
  FlaskConical,
  Package,
} from 'lucide-react';

interface ItemVisualProps {
  imageUrl?: string;
  title: string;
  category: string;
  className?: string;
}

function getCategoryIcon(category: string) {
  switch (category) {
    case 'Electronics':
      return Smartphone;
    case 'ID & Cards':
      return CreditCard;
    case 'Wallets & Bags':
      return Briefcase;
    case 'Books & Notes':
      return BookOpen;
    case 'Keys & Accessories':
      return KeyRound;
    case 'Clothing & Wearables':
      return Shirt;
    case 'Lab & Academic Gear':
      return FlaskConical;
    default:
      return Package;
  }
}

export function ItemVisual({ imageUrl, title, category, className = 'h-44 w-full' }: ItemVisualProps) {
  const [failed, setFailed] = useState(false);
  const Icon = getCategoryIcon(category);

  if (imageUrl && !failed) {
    return (
      <div className={`relative overflow-hidden bg-[#0D1320] ${className}`}>
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col items-center justify-center gap-2 overflow-hidden bg-gradient-to-br from-[#0F1726] via-[#121B2A] to-[#0A101B] border-b border-white/6 px-4 text-center ${className}`}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#101622] text-[#94A3B8]">
        <Icon className="h-5 w-5" />
      </div>
      <span className="max-w-full truncate text-xs font-medium text-[#94A3B8]">
        {category} · No photo attached
      </span>
    </div>
  );
}
