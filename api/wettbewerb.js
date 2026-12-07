'use strict';
const C=require('../lib/wettbewerb/cloud.js');
const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL;
const token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
const redis=url&&token?C.upstash(url,token):null;

module.exports=async(req,res)=>{
  const json=(code,o)=>{ res.statusCode=code; res.setHeader('Content-Type','application/json; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.end(JSON.stringify(o)); };
  if(req.method!=='POST') return json(405,{error:'Nur POST.'});
  if(!redis) return json(500,{error:'Es ist noch keine Datenbank verbunden.'});
  try{
    const body=typeof req.body==='string'?JSON.parse(req.body||'{}'):req.body||{};
    if(JSON.stringify(body).length>60000) return json(413,{error:'Zu groß.'});
    const ip=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||'?').split(',')[0].trim().slice(0,60);
    json(200,await C.behandeln(body,{redis, passwort:process.env.LEHRER_PASSWORT, ip}));
  }catch(e){
    if(!(e instanceof C.Fehler)) console.error(e);
    json(e instanceof C.Fehler?400:500,{error:e instanceof C.Fehler?e.message:'Serverfehler'});
  }
};
