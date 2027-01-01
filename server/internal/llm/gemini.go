package llm

import (
	"encoding/json"
	"net/url"
	"strings"
)

// Google's own Gemini API (generateContent). It has no setting of its own: the
// endpoint tells it apart from a Chat Completions one.

const geminiHost = "generativelanguage.googleapis.com"

// geminiURL is where to ask model when endpoint is the Gemini API: Google's
// host, except for its OpenAI compatible path, or another host's (a proxy's)
// ".../models" or ".../models/<any>:generateContent". The model is the
// configured one, whatever the endpoint names.
func geminiURL(endpoint, model string) (string, bool) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", false
	}
	path := strings.TrimRight(u.Path, "/")
	if i := strings.LastIndex(path, "/models/"); i >= 0 && strings.HasSuffix(path, ":generateContent") {
		path = path[:i+len("/models")]
	}
	if !strings.HasSuffix(path, "/models") {
		if !strings.EqualFold(u.Hostname(), geminiHost) || strings.Contains(path+"/", "/openai/") {
			return "", false
		}
		if path == "" {
			path = "/v1beta"
		}
		path += "/models"
	}
	base := url.URL{Scheme: u.Scheme, Host: u.Host, Path: path}
	return base.String() + "/" + url.PathEscape(strings.TrimPrefix(model, "models/")) + ":generateContent", true
}

func geminiBody(message string) any {
	type part struct {
		Text string `json:"text"`
	}
	type content struct {
		Role  string `json:"role"`
		Parts []part `json:"parts"`
	}
	return map[string]any{"contents": []content{{Role: "user", Parts: []part{{Text: message}}}}}
}

// geminiRefused tells from why an answer ended that it was held back.
func geminiRefused(finishReason string) bool {
	switch finishReason {
	case "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII",
		"IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION":
		return true
	}
	return false
}

// geminiReply is the text of a generateContent answer, without the model's
// thoughts. A blocked prompt or answer also comes with HTTP 200.
func geminiReply(data []byte) (string, error) {
	var out struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
			FinishReason string `json:"finishReason"`
		} `json:"candidates"`
		PromptFeedback struct {
			BlockReason string `json:"blockReason"`
		} `json:"promptFeedback"`
	}
	if json.Unmarshal(data, &out) != nil {
		return "", &Error{"the LLM endpoint gave no Gemini answer"}
	}
	if out.PromptFeedback.BlockReason != "" {
		return "", ErrRefused
	}
	if len(out.Candidates) == 0 {
		return "", &Error{"the LLM endpoint gave no Gemini answer"}
	}
	first := out.Candidates[0]
	if geminiRefused(first.FinishReason) {
		return "", ErrRefused
	}
	var b strings.Builder
	for _, p := range first.Content.Parts {
		if !p.Thought {
			b.WriteString(p.Text)
		}
	}
	if b.Len() == 0 {
		return "", &Error{"the LLM endpoint gave an empty answer"}
	}
	return b.String(), nil
}
