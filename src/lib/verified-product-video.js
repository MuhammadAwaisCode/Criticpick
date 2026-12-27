import 'server-only';

import {createClient} from '@supabase/supabase-js';
import {isYoutubeVideoId} from './product-video.mjs';

export async function verifyAndRegisterProductVideo(id){
  const key=process.env.YOUTUBE_DATA_API_KEY;
  const channel=process.env.CRITICPICK_YOUTUBE_CHANNEL_ID;
  const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;

  const unavailable={
    ok:false,
    rejected:false,
    message:'Video verification unavailable. Retry the same request.'
  };

  if(!isYoutubeVideoId(id)){
    return {
      ok:false,
      rejected:true,
      message:'Invalid YouTube video.'
    };
  }

  if(!key||!supabaseUrl||!serviceKey||
     channel!=='UCZrGB95_CJPGVB1P1GkO3ZA'){
    return unavailable;
  }

  try{
    const url=new URL(
      'https://www.googleapis.com/youtube/v3/videos'
    );

    url.searchParams.set('part','snippet,status');
    url.searchParams.set('id',id);

    const response=await fetch(url,{
      headers:{'x-goog-api-key':key},
      signal:AbortSignal.timeout(15000),
      cache:'no-store'
    });

    if(!response.ok)return unavailable;

    const data=await response.json();

    if(!Array.isArray(data.items))return unavailable;

    const video=data.items[0];

    if(data.items.length!==1||
       video?.id!==id||
       video.snippet?.channelId!==channel||
       video.status?.privacyStatus!=='public'||
       video.status?.embeddable!==true){
      return {
        ok:false,
        rejected:true,
        message:'Only public, embeddable videos from the official CriticPick YouTube channel are allowed.'
      };
    }

    const db=createClient(supabaseUrl,serviceKey,{
      auth:{
        persistSession:false,
        autoRefreshToken:false,
        detectSessionInUrl:false
      }
    });

    const result=await db.rpc(
      'cp_register_verified_youtube_video',
      {
        p_video_id:id,
        p_channel_id:video.snippet.channelId
      }
    );

    if(result.error||result.data!==true)return unavailable;

    return {ok:true};

  }catch{
    return unavailable;
  }
}
