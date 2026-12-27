'use client';

import Image from 'next/image';
import ProductVideo from '@/components/ProductVideo';
import {isYoutubeVideoId} from '@/lib/product-video.mjs';
import {useRef,useState} from 'react';
import {
  FiChevronLeft,
  FiChevronRight,
  FiChevronUp,
  FiChevronDown,
  FiMaximize2,
  FiX,
  FiPlus,
  FiMinus
} from 'react-icons/fi';



const control =
  'rounded-full border bg-white p-2 text-slate-800 shadow-sm';

const clamp = (value,min,max) =>
  Math.max(min,Math.min(max,value));

function ImageViewer({src,title,onMove}) {
  const [scale,setScale]=useState(1);
  const [origin,setOrigin]=useState({x:50,y:50});
  const [failed,setFailed]=useState(false);

  const gesture=useRef(null);
  const lastTap=useRef(0);

  function distance(a,b){
    return Math.hypot(
      a.clientX-b.clientX,
      a.clientY-b.clientY
    );
  }

  function setPosition(event,x,y){
    const box=event.currentTarget.getBoundingClientRect();

    if(!box.width||!box.height)return;

    setOrigin({
      x:clamp((x-box.left)/box.width*100,0,100),
      y:clamp((y-box.top)/box.height*100,0,100)
    });
  }

  function touchStart(event){
    const touches=event.touches;

    gesture.current={
      x:touches[0].clientX,
      y:touches[0].clientY,
      scale,
      distance:touches.length===2
        ?distance(touches[0],touches[1]):0,
      pinched:touches.length>1
    };
  }

  function touchMove(event){
    const g=gesture.current;
    const touches=event.touches;

    if(!g)return;

    if(touches.length===2){
      const current=distance(touches[0],touches[1]);

      if(!g.distance){
        g.distance=current;
        g.scale=scale;
      }

      g.pinched=true;

      if(g.distance>0){
        setScale(clamp(g.scale*current/g.distance,1,4));
      }

      setPosition(
        event,
        (touches[0].clientX+touches[1].clientX)/2,
        (touches[0].clientY+touches[1].clientY)/2
      );
    }else if(touches.length===1&&scale>1){
      setPosition(
        event,
        touches[0].clientX,
        touches[0].clientY
      );
    }
  }

  function touchEnd(event){
    const g=gesture.current;

    if(!g||event.touches.length)return;
    gesture.current=null;

    if(g.pinched)return;

    const touch=event.changedTouches[0];
    if(!touch)return;

    const dx=touch.clientX-g.x;
    const dy=touch.clientY-g.y;

    if(scale===1&&Math.abs(dx)>50&&
       Math.abs(dx)>Math.abs(dy)){
      onMove(dx<0?1:-1);
      return;
    }

    if(Math.hypot(dx,dy)<15){
      const now=Date.now();

      if(now-lastTap.current<300){
        setPosition(event,touch.clientX,touch.clientY);
        setScale(value=>value>1?1:2.5);
        lastTap.current=0;
      }else{
        lastTap.current=now;
      }
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{touchAction:'none'}}
        onTouchStart={touchStart}
        onTouchMove={touchMove}
        onTouchEnd={touchEnd}
        onTouchCancel={()=>{gesture.current=null;}}
        onDoubleClick={event=>{
          setPosition(event,event.clientX,event.clientY);
          setScale(value=>value>1?1:2.5);
        }}
        onPointerMove={event=>{
          if(event.pointerType==='mouse'&&scale>1){
            setPosition(event,event.clientX,event.clientY);
          }
        }}
      >
        {failed?(
          <p className="flex h-full items-center justify-center">
            Image unavailable
          </p>
        ):(
          <Image
            fill
            unoptimized
            src={src}
            sizes="100vw"
            alt={title}
            draggable={false}
            onError={()=>setFailed(true)}
            style={{
              objectFit:'contain',
              transform:'scale('+scale+')',
              transformOrigin:origin.x+'% '+origin.y+'%'
            }}
          />
        )}
      </div>

      <div className="flex items-center justify-center gap-4 p-3">
        <button
          type="button"
          className={control}
          aria-label="Zoom out"
          disabled={scale<=1}
          onClick={()=>setScale(value=>Math.max(1,value-0.5))}
        >
          <FiMinus/>
        </button>

        <span className="text-sm">{Math.round(scale*100)}%</span>

        <button
          type="button"
          className={control}
          aria-label="Zoom in"
          disabled={scale>=4}
          onClick={()=>setScale(value=>Math.min(4,value+0.5))}
        >
          <FiPlus/>
        </button>

        <button
          type="button"
          className="rounded border px-3 py-2 text-sm"
          onClick={()=>{
            setScale(1);
            setOrigin({x:50,y:50});
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}

export default function ProductGallery({images,title,videoId}){
  const [videoSelected,setVideoSelected]=useState(false);
  const hasVideo=isYoutubeVideoId(videoId);
  const [index,setIndex]=useState(0);
  const [failed,setFailed]=useState(null);
  const [hover,setHover]=useState(false);
  const [position,setPosition]=useState({x:50,y:50});
  const [opened,setOpened]=useState(false);

  const thumbnails=useRef(null);
  const dialog=useRef(null);
  const trigger=useRef(null);
  const touch=useRef(null);
  const lastSwipe=useRef(0);

  const current=images[index];

  function select(next){
    if(!images.length)return;

    const target=(next+images.length)%images.length;

    setVideoSelected(false);
    setIndex(target);
    setHover(false);
    setFailed(null);
    setPosition({x:50,y:50});

    thumbnails.current?.children[target]?.scrollIntoView({
      block:'nearest',
      inline:'nearest'
    });
  }

  function move(direction){
    if(images.length>1)select(index+direction);
  }

  function open(){
    if(!current||failed===current||
       Date.now()-lastSwipe.current<350)return;

    const element=dialog.current;

    if(!element||element.open)return;

    setOpened(true);
    setHover(false);
    element.showModal();
  }

  function pointerMove(event){
    if(event.pointerType!=='mouse')return;

    const box=event.currentTarget.getBoundingClientRect();

    setPosition({
      x:clamp((event.clientX-box.left)/box.width*100,0,100),
      y:clamp((event.clientY-box.top)/box.height*100,0,100)
    });

    setHover(true);
  }

  function scrollThumbnails(direction){
    thumbnails.current?.scrollBy({
      top:direction*150,
      left:direction*150,
      behavior:'smooth'
    });
  }

  return (
    <div className="min-w-0 space-y-3">

      <div className="flex flex-col-reverse gap-3 sm:flex-row">

        {(images.length>1||hasVideo)&&(
          <div className="flex min-w-0 items-center gap-2 sm:w-20 sm:shrink-0 sm:flex-col">

            <button
              type="button"
              aria-label="Previous thumbnails"
              className="rounded border p-1"
              onClick={()=>scrollThumbnails(-1)}
            >
              <FiChevronLeft className="sm:hidden"/>
              <FiChevronUp className="hidden sm:block"/>
            </button>

            <div
              ref={thumbnails}
              className="flex min-w-0 flex-1 gap-2 overflow-auto p-1 sm:max-h-[440px] sm:w-full sm:flex-col"
            >
              {images.map((src,i)=>(
                <button
                  key={i}
                  type="button"
                  aria-label={'View image '+(i+1)}
                  aria-pressed={index===i&&!videoSelected}
                  onClick={()=>select(i)}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-md border-2 border-slate-200 aria-pressed:border-purple-700"
                >
                  <Image
                    width={80}
                    height={80}
                    unoptimized
                    src={src}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                </button>
              ))}
              {hasVideo&&(
                <button
                  type="button"
                  aria-label="View product video"
                  aria-pressed={videoSelected}
                  onClick={()=>{
                    setHover(false);
                    setVideoSelected(true);
                  }}
                  className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-md border-2 bg-slate-900 text-xs font-semibold text-white aria-pressed:border-purple-600"
                >
                  <span aria-hidden="true">▶</span>
                  Video
                </button>
              )}
            </div>

            <button
              type="button"
              aria-label="Next thumbnails"
              className="rounded border p-1"
              onClick={()=>scrollThumbnails(1)}
            >
              <FiChevronRight className="sm:hidden"/>
              <FiChevronDown className="hidden sm:block"/>
            </button>
          </div>
        )}

        <div className="relative aspect-square min-w-0 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white">

          {videoSelected&&hasVideo?(
            <div className="flex h-full items-center p-2">
              <ProductVideo
                key={videoId}
                videoId={videoId}
                initialLoaded
              />
            </div>
          ):current&&failed!==current?(
            <button
              ref={trigger}
              type="button"
              aria-label="Open full-screen product image"
              className="relative block h-full w-full cursor-zoom-in overflow-hidden"
              style={{touchAction:'pan-y'}}
              onClick={open}
              onPointerMove={pointerMove}
              onPointerLeave={()=>setHover(false)}
              onTouchStart={event=>{
                const t=event.touches[0];
                touch.current=event.touches.length===1
                  ?{x:t.clientX,y:t.clientY}:null;
              }}
              onTouchEnd={event=>{
                const start=touch.current;
                touch.current=null;
                if(!start)return;

                const t=event.changedTouches[0];
                if(!t)return;

                const dx=t.clientX-start.x;
                const dy=t.clientY-start.y;

                if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)){
                  lastSwipe.current=Date.now();
                  move(dx<0?1:-1);
                }
              }}
              onTouchCancel={()=>{touch.current=null;}}
            >
              <Image
                fill
                unoptimized
                loading="eager"
                src={current}
                sizes="(max-width: 768px) 100vw, 45vw"
                alt={title}
                draggable={false}
                onError={()=>setFailed(current)}
                style={{
                  objectFit:'contain',
                  transform:hover?'scale(2)':'scale(1)',
                  transformOrigin:position.x+'% '+position.y+'%'
                }}
              />
            </button>
          ):(
            <p className="flex h-full items-center justify-center text-sm text-slate-500">
              Image unavailable
            </p>
          )}

          {!videoSelected&&current&&failed!==current&&(
            <button
              type="button"
              aria-label="Full screen"
              onClick={open}
              className={'absolute right-3 top-3 '+control}
            >
              <FiMaximize2/>
            </button>
          )}

          {!videoSelected&&images.length>1&&(
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={()=>move(-1)}
                className={'absolute left-2 top-1/2 -translate-y-1/2 '+control}
              >
                <FiChevronLeft/>
              </button>

              <button
                type="button"
                aria-label="Next image"
                onClick={()=>move(1)}
                className={'absolute right-2 top-1/2 -translate-y-1/2 '+control}
              >
                <FiChevronRight/>
              </button>
            </>
          )}
        </div>
      </div>

      <dialog
        ref={dialog}
        aria-label="Product image viewer"
        className="fixed inset-0 m-auto h-[100dvh] max-h-none w-screen max-w-none border-0 bg-white p-0 backdrop:bg-black"
        onClose={()=>{
          setOpened(false);
          trigger.current?.focus();
        }}
        onKeyDown={event=>{
          if(event.key==='ArrowLeft'){
            event.preventDefault();
            move(-1);
          }
          if(event.key==='ArrowRight'){
            event.preventDefault();
            move(1);
          }
        }}
      >
        <div className="flex h-full min-h-0 flex-col">
          <header className="flex items-center justify-between gap-3 border-b p-3">
            <p className="truncate text-sm font-semibold">
              {title}
            </p>
            <button
              type="button"
              autoFocus
              aria-label="Close image viewer"
              className={control}
              onClick={()=>dialog.current?.close()}
            >
              <FiX size={20}/>
            </button>
          </header>

          {opened&&current&&(
            <ImageViewer
              key={current}
              src={current}
              title={title}
              onMove={move}
            />
          )}

          <div className="flex items-center justify-center gap-5 border-t p-3">
            <button
              type="button"
              className={control}
              disabled={images.length<2}
              aria-label="Previous full-screen image"
              onClick={()=>move(-1)}
            >
              <FiChevronLeft/>
            </button>

            <span aria-live="polite" className="text-sm">
              {index+1} / {images.length}
            </span>

            <button
              type="button"
              className={control}
              disabled={images.length<2}
              aria-label="Next full-screen image"
              onClick={()=>move(1)}
            >
              <FiChevronRight/>
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
