from tools import check_docs


def check(repo, text):
    repo.write("docs/page.md", text)
    repo.write("docs/other page.md", "x")
    repo.git("add", "-A")
    return check_docs.main(["--repo", str(repo.path)])


def test_links_that_lead_somewhere_pass(repo):
    assert check(repo, "[a](other%20page.md#part) [b](/docs/page.md) [c](https://example.test/x) "
                       "[d](#here) [e](mailto:a@example.test) ![f](<other page.md>)") == 0


def test_a_link_to_a_missing_file_fails_and_is_named(repo, capsys):
    assert check(repo, "one\n[a](gone.md)") == 1
    assert "docs/page.md:2" in capsys.readouterr().out


def test_examples_inside_code_are_not_links(repo):
    assert check(repo, "```\n[a](gone.md)\n```\nand `[b](gone.md)`") == 0


def test_no_documents_at_all_is_a_failure(repo):
    assert check_docs.main(["--repo", str(repo.path)]) == 1
