export function imageDimensions(bytes,extension){
  let width,height;
  if(extension==='png'){
    if(bytes.length<24||![137,80,78,71,13,10,26,10].every((value,i)=>bytes[i]===value))throw new Error('Invalid PNG image.');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);width=view.getUint32(16);height=view.getUint32(20);
  }else{
    if(bytes[0]!==255||bytes[1]!==216)throw new Error('Invalid JPEG image.');
    const frames=new Set([192,193,194,195,197,198,199,201,202,203,205,206,207]);let cursor=2;
    while(cursor+3<bytes.length){if(bytes[cursor++]!==255)continue;while(bytes[cursor]===255)cursor++;const marker=bytes[cursor++];if(marker===218||marker===217)break;if(marker===216||marker===1||marker>=208&&marker<=215)continue;const size=(bytes[cursor]<<8)|bytes[cursor+1];if(size<2||cursor+size>bytes.length)throw new Error('Invalid JPEG segment.');if(frames.has(marker)){if(size<8)throw new Error('Invalid JPEG dimensions.');height=(bytes[cursor+3]<<8)|bytes[cursor+4];width=(bytes[cursor+5]<<8)|bytes[cursor+6];break;}cursor+=size;}
  }
  if(!width||!height)throw new Error('Image dimensions could not be read.');
  if(width*height>12000000||width>16000||height>16000)throw new Error('Image pixel limit exceeded. Use an image up to 12 megapixels.');
  return {width,height};
}
