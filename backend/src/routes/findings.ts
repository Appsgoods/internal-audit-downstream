import {Hono} from "hono";import type {Env} from "../middleware/auth";
const app=new Hono<Env>();const roles=["Admin","Auditor"];
app.get("/pics",async c=>{const r=await c.env.DB.prepare("SELECT id,nama FROM users WHERE role='PIC' AND is_active=1 ORDER BY nama LIMIT 20").all();return c.json({data:r.results})});
app.get("/:id",async c=>{const u=c.get("user"),id=c.req.param("id");const row=await c.env.DB.prepare("SELECT f.* FROM findings f WHERE f.id=? AND f.archived_at IS NULL").bind(id).first<any>();if(!row)return c.json({message:"Temuan tidak ditemukan"},404);if(u.role==="PIC"){const own=await c.env.DB.prepare("SELECT id FROM action_plans WHERE finding_id=? AND pic_id=? LIMIT 1").bind(id,u.id).first();if(!own)return c.json({message:"Akses ditolak"},403)}return c.json({data:row})});
app.get("/",async c=>{const u=c.get("user");const page=Math.max(1,Number(c.req.query("page")||1));const limit=20,offset=(page-1)*limit;
 const where=u.role==="PIC"?" AND ap.pic_id=?":"";
 const sql=`SELECT DISTINCT f.id,f.nomor,f.judul,f.status,f.prioritas,f.created_at FROM findings f LEFT JOIN action_plans ap ON ap.finding_id=f.id WHERE f.archived_at IS NULL${where} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`;
 const q=u.role==="PIC"?c.env.DB.prepare(sql).bind(u.id,limit,offset):c.env.DB.prepare(sql).bind(limit,offset);
 const result=await q.all();return c.json({data:result.results,page,limit});
});
app.post("/",async c=>{const u=c.get("user");if(!roles.includes(u.role))return c.json({message:"Akses ditolak"},403);const b=await c.req.json<any>();
 const judul=String(b.judul||"").trim(),deskripsi=String(b.deskripsi||"").trim(),pic=String(b.pic_id||""),target=String(b.target_tanggal||"");
 if(!judul||!deskripsi||!pic||!target)return c.json({message:"Judul, deskripsi, PIC, dan target tanggal wajib diisi"},400);
 const valid=await c.env.DB.prepare("SELECT id FROM users WHERE id=? AND role='PIC' AND is_active=1").bind(pic).first();if(!valid)return c.json({message:"PIC tidak ditemukan atau tidak aktif"},400);
 const id=crypto.randomUUID(),ap=crypto.randomUUID(),created=new Date().toISOString();
 const seq=await c.env.DB.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(nomor,5) AS INTEGER)),0)+1 n FROM findings").first<any>();const nomor=`TMP-${String(seq.n).padStart(3,"0")}`;
 const batch=await c.env.DB.batch([
 c.env.DB.prepare("INSERT INTO findings(id,nomor,judul,deskripsi,prioritas,status,created_by,created_at) VALUES(?,?,?,?,?,'Open',?,?)").bind(id,nomor,judul,deskripsi,"Sedang",u.id,created),
 c.env.DB.prepare("INSERT INTO action_plans(id,finding_id,tindakan,jenis,pic_id,target_tanggal,status,created_at) VALUES(?,?,?,'Korektif',?,?,'Belum Jalan',?)").bind(ap,id,"Tindak lanjut atas temuan: "+judul,pic,target,created)
 ]);return c.json({id,nomor},201);
});
export default app;
