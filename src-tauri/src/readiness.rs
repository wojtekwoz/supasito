// Fixed entry points only. Never run site code, traverse dependencies or follow a link outside the site.
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::Path;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sources {
    llms: bool,
    robots: Option<String>,
    sitemap: bool,
    robots_route: Option<String>,
    sample_details: bool,
    pages: Vec<String>,
}

pub fn inspect(path: &str) -> Result<Sources, String> {
    let root = Path::new(path).canonicalize().map_err(|e| e.to_string())?;
    let file = |rel: &str| {
        let path = root.join(rel).canonicalize().ok()?;
        (path.starts_with(&root) && path.is_file()).then_some(path)
    };
    let asset = |name: &str| {
        ["public", "", "static"].iter().find_map(|dir| {
            let rel = if dir.is_empty() {
                name.to_owned()
            } else {
                format!("{dir}/{name}")
            };
            file(&rel)
        })
    };
    let read = |path| -> Result<String, String> {
        let mut bytes = vec![];
        fs::File::open(path)
            .and_then(|f| f.take(256 * 1024).read_to_end(&mut bytes))
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    };
    let route = |name: &str| ["app", "src/app"].iter().find_map(|dir|
        ["ts", "js"].iter().find_map(|ext| file(&format!("{dir}/{name}.{ext}"))));
    let mut sources = Sources {
        llms: asset("llms.txt").is_some(),
        robots: asset("robots.txt").map(read).transpose()?,
        sitemap: asset("sitemap.xml").is_some() || route("sitemap").is_some(),
        robots_route: route("robots").map(read).transpose()?,
        sample_details: file("site.ts").map(read).transpose()?.is_some_and(|s| s.contains("example.com")),
        pages: vec![],
    };
    for rel in [
        "index.html",
        "public/index.html",
        "src/index.html",
        "src/app.html",
        "src/pages/index.astro",
        "src/layouts/Layout.astro",
        "src/routes/+layout.svelte",
        "src/routes/+page.svelte",
        "app.vue",
        "pages/index.vue",
    ] {
        if let Some(path) = file(rel) {
            sources.pages.push(read(path)?);
        }
    }
    for entry in [
        "app/layout",
        "app/page",
        "pages/index",
        "pages/_app",
        "pages/_document",
    ] {
        for prefix in ["", "src/"] {
            if let Some(path) = ["tsx", "jsx", "js", "mdx"]
                .iter()
                .find_map(|ext| file(&format!("{prefix}{entry}.{ext}")))
            {
                sources.pages.push(read(path)?);
            }
        }
    }
    Ok(sources)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_starter_routes_and_placeholders() {
        let data = inspect(concat!(env!("CARGO_MANIFEST_DIR"), "/../starters/next")).unwrap();
        assert!(data.sample_details && data.sitemap && data.robots_route.unwrap().contains("userAgent"));
        assert!(data.pages.iter().any(|page| page.contains("export const metadata")));
    }

    #[test]
    fn reads_only_site_entry_points() {
        let tmp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let site = tmp.join("site");
        fs::create_dir_all(site.join("public")).unwrap();
        fs::create_dir_all(site.join("src/app")).unwrap();
        fs::write(site.join("public/llms.txt"), "# Company").unwrap();
        fs::write(site.join("robots.txt"), "User-agent: *").unwrap();
        fs::write(site.join("src/app/layout.tsx"), "layout").unwrap();
        fs::write(site.join("src/app/page.tsx"), "page").unwrap();
        fs::write(tmp.join("private"), "outside").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.join("private"), site.join("sitemap.xml")).unwrap();
        let data = inspect(site.to_str().unwrap()).unwrap();
        assert!(data.llms && !data.sitemap);
        assert_eq!(data.robots.as_deref(), Some("User-agent: *"));
        assert_eq!(data.pages, ["layout", "page"]);
        fs::remove_dir_all(tmp).unwrap();
    }
}
