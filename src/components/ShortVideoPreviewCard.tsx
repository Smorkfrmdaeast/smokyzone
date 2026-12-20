import React from 'react';
import { Play, Volume2 } from 'lucide-react';
import { VideoClipItem } from '../data';

interface ShortVideoPreviewCardProps {
  clip: VideoClipItem;
  onClick: () => void;
}

// Lightweight poster-only card. The actual uploaded video is fetched by
// CelebrityVideoModal only after a visitor opens a clip, avoiding background
// downloads, autoplay decoding and continuous canvas animation on the homepage.
export const ShortVideoPreviewCard: React.FC<ShortVideoPreviewCardProps> = ({
  clip,
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Play ${clip.title} with sound`}
      className="group text-left rounded-2xl overflow-hidden bg-[#0F1D38]/60 border border-white/10 hover:border-[#1E90FF]/60 hover:bg-[#0F1D38] transition-colors cursor-pointer flex flex-col justify-between shadow-lg focus:outline-none focus:ring-2 focus:ring-[#1E90FF]"
    >
      <div className="h-52 bg-black relative overflow-hidden flex items-center justify-center">
        <img
          src={clip.thumbnail}
          alt={clip.title}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          className="w-full h-full object-cover"
        />
        <div className="absolute top-3 left-3 flex items-center gap-1.5 z-10">
          <span className="px-2 py-0.5 rounded-full bg-red-600/90 text-white text-[9px] font-mono tracking-wider flex items-center gap-1 uppercase font-bold shadow">
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            VIDEO CLIP
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/70 text-slate-300 text-[9px] font-mono border border-white/10">
            TAP TO PLAY
          </span>
        </div>
        <span className="absolute bottom-3 right-3 bg-black/85 text-white text-[11px] font-mono px-2 py-0.5 rounded border border-white/10 z-10 font-bold">
          0:05
        </span>
        <div className="absolute inset-0 bg-black/25 group-hover:bg-black/10 flex items-center justify-center transition-colors z-10">
          <div className="w-12 h-12 rounded-full bg-[#1E90FF]/90 text-white flex items-center justify-center shadow-[0_0_20px_rgba(30,144,255,0.6)] group-hover:scale-105 transition-transform">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>
        <span className="absolute top-3 right-3 bg-black/60 text-[#1E90FF] text-[10px] font-mono px-2 py-0.5 rounded border border-white/10 z-10">
          {clip.tag}
        </span>
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between text-[11px] font-mono text-[#1E90FF] mb-1">
            <span className="truncate pr-2 font-semibold">{clip.artistOrTopic}</span>
            <span className="text-slate-400 flex-shrink-0">{clip.views}</span>
          </div>
          <h4 className="text-base font-bold text-white mb-1.5 font-['Outfit',sans-serif] group-hover:text-[#1E90FF] transition-colors leading-snug">
            {clip.title}
          </h4>
          <p className="text-xs text-slate-300 leading-relaxed line-clamp-2 mb-3">
            {clip.subtitle}
          </p>
        </div>
        <div className="pt-3 border-t border-white/5 flex items-center justify-between text-xs font-semibold text-[#1E90FF]">
          <span className="flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5" />
            <span>Tap for Fullscreen + Sound</span>
          </span>
          <span className="text-[10px] font-mono text-slate-400">0:05 HD</span>
        </div>
      </div>
    </button>
  );
};
