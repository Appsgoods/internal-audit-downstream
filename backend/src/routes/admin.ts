import {Hono} from "hono";import {hash} from "bcryptjs";import type {Env} from "../middleware/auth";
const app=new Hono<Env>();
app.get("/users",async c=>{const r=await c.env.DB.prepare("SELECT id,nama,email,role,departemen,is_active,created_at FROM users ORDER BY nama LIMIT 20").all();return c.json({data:r.results})});
app.post("/users",async c=>{const b=await c.req.json<any>();const nama=String(b.nama||"").trim(),email=String(b.email||"").trim().toLowerCase(),password=String(b.password||""),role=String(b.role||"");
 if(!nama||!email||password.length<10||!["Admin","Auditor","PIC"].includes(role))return c.json({message:"Data user tidak valid. Password minimal 10 karakter."},400);
 const id=crypto.randomUUID();try{await c.env.DB.prepare("INSERT INTO users(id,nama,email,password_hash,role,departemen,is_active,created_at) VALUES(?,?,?,?,?,?,1,?)").bind(id,nama,email,await hash(password,12),role,String(b.departemen||""),new Date().toISOString()).run();return c.json({id},201)}catch{return c.json({message:"Email sudah digunakan atau data tidak valid"},409)}
});
app.patch("/users/:id/deactivate",async c=>{await c.env.DB.prepare("UPDATE users SET is_active=0 WHERE id=?").bind(c.req.param("id")).run();return c.json({message:"User dinonaktifkan"})});
export default app;
