module.exports = (req, res) => {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  res.setHeader("Cache-Control", "no-store");
  res.json({
    url: "https://rjkhxmpiusqgnjdwsxbu.supabase.co",
    key: key.startsWith("sb_publishable_") ? key : "",
  });
};
