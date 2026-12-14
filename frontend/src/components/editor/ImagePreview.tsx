'use client';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';

export function ImagePreview({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown',key,true);
    return () => { window.removeEventListener('keydown',key,true); if (previous?.isConnected) previous.focus(); };
  }, [onClose]);
  return createPortal(<div data-image-preview role="dialog" aria-modal="true" aria-label={`Preview ${name}`} onMouseDown={event => { if(event.target===event.currentTarget)onClose(); }} style={{position:'fixed',inset:0,zIndex:110000,background:'rgba(9,20,40,.88)',display:'flex',flexDirection:'column',padding:24,fontFamily:'inherit'}}>
    <header style={{display:'flex',alignItems:'center',gap:16,color:'#fff',paddingBottom:18}}><span style={{flex:1,fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{name}</span><a href={src} download={name} target="_blank" rel="noopener noreferrer" aria-label={`Open original ${name}`} style={{color:'#fff',display:'flex',padding:7}}><Download size={18}/></a><button ref={close} type="button" onClick={onClose} aria-label="Close image preview" style={{border:0,background:'transparent',color:'#fff',cursor:'pointer',display:'flex',padding:7}}><X size={22}/></button></header>
    <div onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }} style={{flex:1,minHeight:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={name} style={{maxWidth:'100%',maxHeight:'100%',objectFit:'contain',borderRadius:4,background:'#fff'}}/>
    </div>
  </div>,document.body);
}
