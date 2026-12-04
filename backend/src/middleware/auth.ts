import type { Context,Next } from "hono";
import { jwt } from "hono/jwt";
export type Env={Bindings:{DB:D1Database;JWT_SECRET:string;BOOTSTRAP_ADMIN_EMAIL?:string;BOOTSTRAP_ADMIN_PASSWORD?:string};Variables:{user:{id:string;nama:string;email:string;role:string;departemen?:string}}};
export async function auth(c:Context<Env>,next:Next){
 const h=c.req.header("Authorization");if(!h?.startsWith("Bearer "))return c.json({message:"Silakan login"},401);
 try{const payload=await (await jwt({secret:c.env.JWT_SECRET,alg:"HS256"})(c,next)) as any; c.set("user",payload); }catch{return c.json({message:"Sesi tidak valid atau sudah berakhir"},401)}
}
export const allow=(...roles:string[])=>(c:Context<Env>,next:Next)=>{if(!roles.includes(c.get("user")?.role))return c.json({message:"Akses ditolak"},403);return next()};
