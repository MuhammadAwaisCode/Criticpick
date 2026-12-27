'use client';

import {useState} from 'react';
import {youtubeEmbedUrl} from '@/lib/product-video.mjs';

export default function ProductVideo({
  videoId,
  initialLoaded=false
}){
  const [loaded,setLoaded]=useState(initialLoaded);
  const src=youtubeEmbedUrl(videoId);

  if(!src)return null;

  return (
    <div className="w-full space-y-2">
      <div className="aspect-video overflow-hidden rounded-lg bg-black">
        {loaded?(
          <iframe
            src={src}
            title="Official CriticPick product video"
            className="h-full w-full border-0"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ):(
          <button
            type="button"
            onClick={()=>setLoaded(true)}
            className="flex h-full w-full items-center justify-center text-sm font-semibold text-white"
          >
            Play official product video
          </button>
        )}
      </div>
      <a
        href={'https://www.youtube.com/watch?v='+videoId}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-purple-700 underline"
      >
        Watch on YouTube
      </a>
    </div>
  );
}
