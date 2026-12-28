import { memo, useEffect, useState } from 'react';
import {
  Bot,
  Boxes,
  Camera,
  Castle,
  Crosshair,
  Crown,
  Flame,
  Gamepad2,
  Gem,
  Gift,
  Hash,
  KeyRound,
  Music2,
  PlaySquare,
  Radio,
  Send,
  Smartphone,
  Sparkles,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';

interface GameEmblemProps {
  gameId: string;
  name?: string;
  coverUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const GameEmblem = memo(function GameEmblem({ gameId, name = '', coverUrl, size = 'md' }: GameEmblemProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [coverUrl]);

  const boxSize =
    size === 'sm' ? 'h-11 w-11 rounded-[15px]' : size === 'lg' ? 'h-[72px] w-[72px] rounded-[22px]' : 'h-[52px] w-[52px] rounded-[17px]';
  const iconSize = size === 'sm' ? 20 : size === 'lg' ? 30 : 23;

  if (coverUrl && !imgError) {
    return (
      <div className={`clay-icon ${boxSize} shrink-0 overflow-hidden`}>
        <img
          src={coverUrl}
          alt={name || gameId}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const Icon =
    gameId === 'freefire'
      ? Flame
      : gameId === 'pubg'
        ? Crosshair
        : gameId === 'mlbb'
          ? Swords
          : gameId === 'bigo'
            ? Radio
            : gameId === 'roblox'
              ? Boxes
              : gameId === 'standoff2'
                ? Crosshair
                : gameId === 'clashofclans'
                  ? Castle
                  : gameId === 'steam'
                    ? Gamepad2
                    : gameId === 'tg-stars'
                      ? Star
                      : gameId === 'tg-premium'
                        ? Crown
                        : gameId === 'tg-gifts'
                          ? Gift
                          : gameId === 'nft-rent'
                            ? KeyRound
                            : gameId === 'tg-nft'
                              ? Gem
                              : gameId === 'tg-numbers'
                              ? Hash
                              : gameId === 'tg-account'
                                ? Smartphone
                                : gameId === 'tg-giveaway'
                                  ? Trophy
                                  : gameId === 'ai-shop'
                                    ? Bot
                                    : gameId === 'smm-telegram'
                            ? Send
                            : gameId === 'smm-instagram'
                              ? Camera
                              : gameId === 'smm-youtube'
                                ? PlaySquare
                                : gameId === 'smm-tiktok'
                                  ? Music2
                                  : Sparkles;

  return (
    <div
      className={`clay-icon-soft ${boxSize} shrink-0 flex items-center justify-center`}
      aria-hidden="true"
    >
      <Icon size={iconSize} strokeWidth={1.9} />
    </div>
  );
});
