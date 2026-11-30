from medialab.stream import images


def test_provider_copy_of_a_tmdb_image_is_fetched_in_full_size():
    u = "http://provider.example/posters/ztDdhv8O92O2pSyoTbdwLwsNYz0..jpg"
    assert images.hd_source(u, 2560) == "https://image.tmdb.org/t/p/original/ztDdhv8O92O2pSyoTbdwLwsNYz0.jpg"
    assert images.hd_source(u, 1280) == "https://image.tmdb.org/t/p/w1280/ztDdhv8O92O2pSyoTbdwLwsNYz0.jpg"
    assert images.hd_source(u, 256) is None          # une petite case : l'image du fournisseur suffit


def test_small_tmdb_sizes_are_raised_and_other_images_left_alone():
    assert images.hd_source("https://image.tmdb.org/t/p/w300/abc.jpg", 1920) == "https://image.tmdb.org/t/p/original/abc.jpg"
    assert images.hd_source("http://provider.example/posters/965025.jpg", 1920) is None
    assert images.hd_source("http://provider.example/logo/tf1.png", 1920) is None


def test_hd_and_old_copies_do_not_share_a_cache_entry():
    u = "http://provider.example/posters/ztDdhv8O92O2pSyoTbdwLwsNYz0..jpg"
    assert images._key(u, 1280) != __import__("hashlib").sha1(f"{u}\n1280".encode()).hexdigest()


def test_falls_back_to_the_provider_image(monkeypatch, tmp_path):
    monkeypatch.setattr(images, "cache_dir", lambda: tmp_path)
    asked = []

    def fake(url, ua):
        asked.append(url)
        if "tmdb" in url:
            raise images.ImageError("HTTP 404")
        from PIL import Image
        import io
        b = io.BytesIO()
        Image.new("RGB", (520, 293)).save(b, "JPEG")
        return b.getvalue()

    monkeypatch.setattr(images, "_download", fake)
    p = images.get("http://provider.example/posters/ztDdhv8O92O2pSyoTbdwLwsNYz0..jpg", 1920)
    assert p.exists() and asked[0].startswith("https://image.tmdb.org/") and "provider" in asked[1]


def test_provider_tags_in_front_of_titles_are_ignored_by_search():
    from medialab.stream.search import _untag, _word_hit
    assert _untag("|FR| The Amazing Spider-Man") == "The Amazing Spider-Man"
    assert _untag("FR - TF1 HD") == "TF1 HD"
    assert _untag("Mr. Robot") == "Mr. Robot"
    assert _word_hit("spiderman", ["the", "amazing", "spider", "man"], "the amazing spider man") > 0
    assert _word_hit("spidrman", ["amazing", "spider", "man"], "amazing spider man") > 0


def test_search_filter_returns_only_the_chosen_kind(monkeypatch):
    from medialab.stream import catalog, search
    asked = []
    monkeypatch.setattr(search, "rank", lambda store, aid, typ, q, limit: asked.append(typ) or [])
    monkeypatch.setattr(catalog, "search_all", lambda *a, **k: {"programmes": ["p"]})
    out = search.search(None, "a", "p", False, "batman", "", 90, "movie")
    assert asked == ["movie"] and out["live"] == [] and out["series"] == [] and out["programmes"] == []
    asked.clear()
    out = search.search(None, "a", "p", False, "tf1", "", 90, "live")
    assert asked == ["live"] and out["programmes"] == ["p"]
