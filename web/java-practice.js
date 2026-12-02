"use strict";

const javaLevels = {easy: "Easy", medium: "Medium", hard: "Hard"};
const javaDayKey = new Intl.DateTimeFormat("sv-SE", {dateStyle: "short", timeZone: "Europe/Zurich"});
const javaDateLabel = new Intl.DateTimeFormat("en-GB", {dateStyle: "long", timeZone: "Europe/Zurich"});
const firstJavaDay = Date.UTC(2026, 11, 2);

function dailyJavaProblems(instant = new Date()) {
  const day = javaDayKey.format(instant);
  const offset = (Date.parse(day) - firstJavaDay) / 86_400_000;
  return Object.fromEntries(Object.entries(javaProblems).map(([level, problems]) => [
    level, problems[((offset % problems.length) + problems.length) % problems.length],
  ]));
}

function javaProject(problem) {
  const [, signature, , cases] = problem;
  const solution = [
    "import java.util.*;", "", "public class Solution {",
    "    public static " + signature + " {",
    '        throw new UnsupportedOperationException("Write your solution here.");',
    "    }", "}", "",
  ].join("\n");
  const checks = cases.map(([args, expected], index) =>
    "        check(" + (index + 1) + ", " + JSON.stringify("solve(" + args + ")")
    + ", " + expected + ", () -> Solution.solve(" + args + "));").join("\n");
  const suite = [
    "import java.util.Arrays;",
    "import java.util.Objects;",
    "import java.util.function.Supplier;",
    "",
    "public class Tests {",
    "    private static int passed;",
    "",
    "    public static void main(String[] args) {",
    checks,
    '        System.out.println("\\n" + passed + " of ' + cases.length + ' tests passed.");',
    "    }",
    "",
    "    private static void check(int test, String call, Object expected, Supplier<Object> solution) {",
    "        try {",
    "            Object actual = solution.get();",
    "            if (Objects.deepEquals(expected, actual)) {",
    "                passed++;",
    '                System.out.println("PASS " + test + ": " + call);',
    "            } else {",
    '                System.out.println("FAIL " + test + ": " + call);',
    '                System.out.println("  Expected " + display(expected) + ", got " + display(actual));',
    "            }",
    "        } catch (RuntimeException error) {",
    '            System.out.println("FAIL " + test + ": " + call + "\\n  " + error);',
    "        }",
    "    }",
    "",
    "    private static String display(Object value) {",
    "        if (value instanceof String text) return '\"' + text + '\"';",
    "        String wrapped = Arrays.deepToString(new Object[]{value});",
    "        return wrapped.substring(1, wrapped.length() - 1);",
    "    }",
    "}", "",
  ].join("\n");
  return {
    main: "Tests",
    files: [{path: "Solution.java", content: solution}, {path: "Tests.java", content: suite}],
  };
}

function createJavaPractice({content, escapeHTML}) {
  const drafts = new Map();
  const storageKey = "sevennews-java-drafts";
  let worker;
  let activeRun;

  function readDraft(title, starter) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      return drafts.get(title) ?? saved[title] ?? starter;
    } catch {
      return drafts.get(title) ?? starter;
    }
  }

  function saveDraft(title, code) {
    drafts.set(title, code);
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      saved[title] = code;
      localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      // The current editor can keep working when storage is disabled.
    }
  }

  function finish(output, terminate = false) {
    if (!activeRun) return;
    clearTimeout(activeRun.timeout);
    activeRun.output.textContent = output;
    activeRun.status.textContent = "";
    activeRun.run.disabled = false;
    activeRun.stop.hidden = true;
    activeRun = undefined;
    if (terminate) {
      worker.terminate();
      worker = undefined;
    }
  }

  function leave() {
    finish("Run stopped.", true);
  }

  function runTests(project, editor, run, stop, status, output) {
    if (!worker) {
      worker = new Worker("java-worker.js", {type: "module"});
      worker.addEventListener("message", ({data}) => {
        if (!activeRun) return;
        if (data.phase) activeRun.status.textContent = data.phase;
        else finish(data.output);
      });
      worker.addEventListener("error", () => {
        finish("The Java compiler could not start in this browser.", true);
      });
    }
    activeRun = {
      run, stop, status, output,
      timeout: setTimeout(() => finish("The run timed out.", true), 30000),
    };
    output.textContent = "";
    status.textContent = "Preparing Java compiler…";
    run.disabled = true;
    stop.hidden = false;
    project.files[0].content = editor.value;
    worker.postMessage(project);
  }

  function render(requested) {
    const level = Object.hasOwn(javaLevels, requested) ? requested : "easy";
    if (content.querySelector(".java-practice")?.dataset.level === level) return;
    leave();
    const today = new Date();
    const problem = dailyJavaProblems(today)[level];
    const [title, signature, description, cases] = problem;
    const date = javaDayKey.format(today);
    const dateLabel = javaDateLabel.format(today);
    content.innerHTML = '<div class="java-practice" data-level="' + level + '">'
      + '<div class="page-intro"><div><h1 tabindex="-1">Daily Java</h1>'
      + '<p><time datetime="' + date + '">' + dateLabel + '</time></p></div></div>'
      + '<nav class="java-levels" aria-label="Problem difficulty">'
      + Object.entries(javaLevels).map(([key, name]) =>
        '<a class="button secondary" href="#java/' + key + '"'
        + (key === level ? ' aria-current="page"' : "") + '>' + name + '</a>').join("")
      + '</nav><section class="java-problem" aria-labelledby="java-problem-title">'
      + '<h2 id="java-problem-title">' + escapeHTML(title) + '</h2>'
      + '<p>' + escapeHTML(description) + '</p>'
      + '<p><code>' + escapeHTML(signature) + '</code></p>'
      + '<h3>Examples</h3><ul class="java-examples">' + cases.slice(0, 2).map(([args, expected]) =>
        '<li><code>' + escapeHTML("solve(" + args + ")") + '</code>'
        + '<span>Returns <code>' + escapeHTML(expected) + '</code></span></li>').join("")
      + '</ul></section><section class="java-editor" aria-label="Java editor">'
      + '<label for="java-code"><strong>Solution.java</strong></label>'
      + '<textarea id="java-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" maxlength="16000"></textarea>'
      + '<div class="java-actions"><button type="button" class="button primary" id="java-run">Run tests</button>'
      + '<button type="button" class="button secondary" id="java-stop" hidden>Stop</button>'
      + '<span id="java-status" class="field-hint" role="status"></span></div>'
      + '<pre class="java-output" id="java-output" role="log" aria-label="Test results"></pre>'
      + '</section></div>';
    const project = javaProject(problem);
    const editor = content.querySelector("#java-code");
    const run = content.querySelector("#java-run");
    const stop = content.querySelector("#java-stop");
    const status = content.querySelector("#java-status");
    const output = content.querySelector("#java-output");
    editor.value = readDraft(title, project.files[0].content);
    editor.addEventListener("input", () => saveDraft(title, editor.value));
    run.addEventListener("click", () => {
      try {
        runTests(project, editor, run, stop, status, output);
      } catch {
        const message = "The Java compiler could not start in this browser.";
        if (activeRun) finish(message, true);
        else output.textContent = message;
      }
    });
    stop.addEventListener("click", leave);
  }

  return {render, leave};
}
