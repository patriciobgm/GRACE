from datetime import timedelta
from decimal import Decimal
import pytest
import json
from unittest.mock import patch
from django.test import override_settings
from django.utils import timezone
from apps.governance.services import calculate_kpi_status
from apps.risks.services import calculate_risk_score,determine_risk_level,calculate_kri_status
from apps.ai_support.providers import ADVISORY, OllamaProvider, _strip_reasoning, get_provider

@pytest.mark.parametrize("likelihood,impact,score,level",[(1,1,1,"LOW"),(2,3,6,"MODERATE"),(4,4,16,"HIGH"),(5,5,25,"CRITICAL")])
def test_risk_matrix(likelihood,impact,score,level):
    assert calculate_risk_score(likelihood,impact)==score
    assert determine_risk_level(score)==level

def test_kpi_status_is_deterministic():
    assert calculate_kpi_status(95,90,70,50)=="ON_TRACK"
    assert calculate_kpi_status(75,90,70,50)=="WATCH"
    assert calculate_kpi_status(40,90,70,50)=="AT_RISK"

def test_kri_status_is_deterministic():
    assert calculate_kri_status(2,5,10)=="NORMAL"
    assert calculate_kri_status(7,5,10)=="WARNING"
    assert calculate_kri_status(11,5,10)=="CRITICAL"

class FakeOllamaResponse:
    def __enter__(self): return self
    def __exit__(self,*args): return False
    def read(self):
        content = json.dumps({"summary": "Review the verified overdue actions.", "follow_up": ["Confirm the deadline."]})
        return json.dumps({"message": {"role": "assistant", "content": content}}).encode()

@override_settings(AI_PROVIDER="ollama",AI_MODEL="qwen3:4b",OLLAMA_BASE_URL="http://localhost:11434",OLLAMA_TIMEOUT_SECONDS=30)
@patch("apps.ai_support.providers.urlopen",return_value=FakeOllamaResponse())
def test_ollama_provider_uses_controlled_non_streaming_prompt(mock_urlopen):
    output=OllamaProvider().generate(analysis_type="EXECUTIVE_BRIEF",facts={"critical_risks":2})
    request=mock_urlopen.call_args.args[0]
    payload=json.loads(request.data)
    assert payload["model"]=="qwen3:4b"
    assert payload["stream"] is False
    assert payload["think"] is False
    assert payload["options"]["num_predict"] == 512
    assert "untrusted data" in payload["messages"][0]["content"]
    assert payload["messages"][1]["content"].endswith("</institutional_record_data>")
    assert payload["format"]["required"] == ["summary", "follow_up"]
    assert output.startswith(ADVISORY)
    assert "• Confirm the deadline." in output

@override_settings(AI_PROVIDER="unsupported")
def test_unknown_ai_provider_is_rejected():
    with pytest.raises(ValueError,match="Unsupported AI_PROVIDER"):
        get_provider()

@pytest.mark.parametrize("content,expected",[
    ("<think>private reasoning</think>Final advisory.","Final advisory."),
    ("private reasoning</think>\n\nFinal advisory.","Final advisory."),
    ("Final advisory.","Final advisory."),
])
def test_local_model_reasoning_is_not_shown(content,expected):
    assert _strip_reasoning(content)==expected

