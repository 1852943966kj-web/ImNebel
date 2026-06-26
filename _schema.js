const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: "postgresql://postgres:123456@localhost:5432/sanqingqi_bi" });
  await c.connect();
  for (const t of ["ds_26__duanshipin_tuiguang_table","ds_26__shangpintuiguang_table"]) {
    const exists = await c.query("SELECT EXISTS (SELECT 1 FROM pg_tables WHERE tablename=$1)", [t]);
    console.log(t + " exists:", exists.rows[0].exists);
    if (exists.rows[0].exists) {
      const cols = await c.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_name=$1 ORDER BY ordinal_position LIMIT 10", [t]);
      cols.rows.forEach(r => console.log("  " + r.column_name + " -> " + r.data_type));
    }
  }
  await c.end();
})();
